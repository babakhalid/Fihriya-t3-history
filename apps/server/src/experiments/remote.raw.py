"""Runs one experiment on another computer: sends the folder, runs the command, brings the results back.

The job comes as JSON in FIHRIYA_JOB, never as an argument, since arguments are visible to every
process. The computer is always given back, also when this program is stopped.
"""

import base64
import json
import os
import shlex
import signal
import subprocess
import sys
import tarfile
import tempfile
import threading
import time
import urllib.error
import urllib.request

job = json.loads(os.environ.pop("FIHRIYA_JOB"))
MINUTES = job["minutes"]
SECONDS = MINUTES * 60
# Time to start, install and send files, on top of the run itself.
SPARE = 15 * 60
SKIP = {"runs", ".venv", "__pycache__", ".git", "node_modules", ".DS_Store"}


def stopped(*_):
    # A second signal must not interrupt giving the computer back.
    signal.signal(signal.SIGTERM, signal.SIG_IGN)
    signal.signal(signal.SIGINT, signal.SIG_IGN)
    sys.exit(143)


signal.signal(signal.SIGTERM, stopped)
signal.signal(signal.SIGINT, stopped)


def say(text):
    print(f"[fihriya] {text}", flush=True)


def out(text):
    if isinstance(text, bytes):
        sys.stdout.buffer.write(text)
    else:
        sys.stdout.write(text)
    sys.stdout.flush()


def pack(target):
    with tarfile.open(target, "w:gz") as tar:
        for name in sorted(os.listdir(job["dir"])):
            if name not in SKIP:
                tar.add(
                    os.path.join(job["dir"], name),
                    arcname=name,
                    filter=lambda item: None if os.path.basename(item.name) in SKIP else item,
                )


def unpack(source):
    with tarfile.open(source, "r:gz") as tar:
        tar.extractall(job["results"], filter="data")


def fetch(download, *names):
    """A run that was cut off at its time limit has nothing to bring back."""
    try:
        download(*names)
    except Exception as error:
        say(f"Its results could not be fetched: {error}")


def script(folder, incoming, outgoing):
    """What runs over there. It finds or installs uv, since most experiments use it."""
    return f"""exec 2>&1
work={folder}
mkdir -p "$work/results" && cd "$work" && tar xzf {incoming} || exit 97
export RESULTS_DIR="$work/results" PYTHONUNBUFFERED=1 PATH="$HOME/.local/bin:$PATH"
if ! command -v uv >/dev/null 2>&1; then
  python3 -m pip install -q uv >/dev/null 2>&1 ||
    curl -LsSf https://astral.sh/uv/install.sh 2>/dev/null | sh >/dev/null 2>&1 ||
    echo "[fihriya] uv is not available here"
fi
sh -c {shlex.quote(job["command"])}
code=$?
tar czf {outgoing} -C "$work/results" .
exit $code
"""


def modal_run(incoming, outgoing):
    import modal

    app = modal.App.lookup("fihriya", create_if_missing=True)
    image = (
        modal.Image.from_registry(job["image"])
        if job["image"]
        else modal.Image.debian_slim().pip_install("uv")
    )
    say("Starting a machine on Modal")
    sandbox = modal.Sandbox.create(app=app, image=image, gpu=job["gpu"], timeout=SECONDS + SPARE)
    try:
        sandbox.filesystem.copy_from_local(incoming, "/tmp/in.tgz")
        run = sandbox.exec(
            "sh",
            "-c",
            script("/tmp/work", "/tmp/in.tgz", "/tmp/out.tgz"),
            env=job["env"],
            timeout=SECONDS,
        )
        for text in run.stdout:
            out(text)
        code = run.wait()
        fetch(sandbox.filesystem.copy_to_local, "/tmp/out.tgz", outgoing)
        return code
    finally:
        sandbox.terminate()


def daytona_run(incoming, outgoing):
    from daytona import Daytona, DaytonaConfig

    client = Daytona(DaytonaConfig(api_key=job["secrets"]["apiKey"])).v2
    policy = {"timeout_seconds": SECONDS + SPARE, "on_timeout": "delete"}
    image = job["image"]
    say("Starting a machine on Daytona")
    if job["gpu"]:
        kind, _, count = job["gpu"].partition(":")
        sandbox = client.create_gpu(
            image or "python:3.12",
            gpu_type=kind.lower(),
            gpu_count=int(count or 1),
            lifecycle_policy=policy,
        )
    else:
        named = [image] if image else []
        sandbox = client.create(*named, lifecycle_policy=policy)
    try:
        sandbox.fs.upload_file(incoming, "/tmp/in.tgz")
        run = sandbox.process.start(
            script("/tmp/work", "/tmp/in.tgz", "/tmp/out.tgz"),
            shell="sh",
            env=job["env"],
            execution_timeout=SECONDS,
        )
        for event in run.stream_logs():
            if event.type == "log":
                out(event.frame.data)
        ended = run.wait()
        fetch(sandbox.fs.download_file, "/tmp/out.tgz", outgoing)
        return 1 if ended.exit_code is None else ended.exit_code
    finally:
        sandbox.delete()


def hf_jobs_run(incoming, outgoing):
    from huggingface_hub import HfApi

    api = HfApi(token=job["secrets"]["apiKey"])
    with tempfile.TemporaryDirectory() as shared:
        os.replace(incoming, os.path.join(shared, "in.tgz"))
        volume = api.sync_job_volume(
            shared, "/fihriya", remote_name=f"fihriya-{job['name']}", read_only=False
        )
        place = f"hf://buckets/{volume.source}/{volume.path}"
        body = script("/tmp/work", "/fihriya/in.tgz", "/fihriya/out.tgz")
        info = None
        try:
            say("Starting a job on Hugging Face")
            info = api.run_job(
                image=job["image"] or "ghcr.io/astral-sh/uv:python3.12-bookworm",
                command=["sh", "-c", body],
                flavor=job["gpu"] or "cpu-basic",
                timeout=SECONDS,
                # Encrypted over there, unlike plain environment variables.
                secrets=job["env"],
                volumes=[volume],
            )
            say(info.url)
            for line in api.fetch_job_logs(job_id=info.id, follow=True):
                out(line if line.endswith("\n") else line + "\n")
            ended = api.wait_for_job(info.id).status
            info = None
            if ended.message:
                say(ended.message)
            api.sync_bucket(place, shared, quiet=True)
            made = os.path.join(shared, "out.tgz")
            if os.path.exists(made):
                os.replace(made, outgoing)
            # Hugging Face says whether it worked, not the exit code itself.
            return 0 if str(getattr(ended.stage, "value", ended.stage)) == "COMPLETED" else 1
        finally:
            if info is not None:
                api.cancel_job(job_id=info.id)
            try:
                api.batch_bucket_files(
                    volume.source,
                    delete=[f"{volume.path}/{name}" for name in ("in.tgz", "out.tgz")],
                )
            except Exception as error:
                say(f"Its files are still in {place}: {error}")


BOAT = "https://boat.dev/api/v1"


def boat(method, path, body=None, headers=None, tries=20):
    request = urllib.request.Request(
        BOAT + path,
        method=method,
        data=None if body is None else json.dumps(body).encode(),
        headers={
            "Authorization": f"Bearer {job['secrets']['apiKey']}",
            "Content-Type": "application/json",
            "User-Agent": "fihriya",
            **(headers or {}),
        },
    )
    for attempt in range(tries):
        try:
            with urllib.request.urlopen(request, timeout=120) as answer:
                return json.loads(answer.read() or b"{}")
        except urllib.error.HTTPError as error:
            said = error.read().decode(errors="replace")
            starting = error.code == 409 and "sandbox_" in said
            if attempt + 1 < tries and (starting or error.code == 429):
                time.sleep(min(int(error.headers.get("Retry-After") or 3), 60))
                continue
            raise RuntimeError(f"boat.dev answered {error.code}: {said[:500]}") from None


def boat_run(incoming, outgoing):
    home = "/home/user/fihriya"
    say("Starting a machine on boat.dev")
    made = boat("POST", "/sandboxes", {"type": "default", "ttlSeconds": SECONDS + SPARE})
    machine = made["sandbox"]["id"]
    at = f"/sandboxes/{machine}"

    def sh(command, **more):
        return boat("POST", f"{at}/commands", {"command": command, "timeoutSeconds": 60, **more})

    try:
        until = time.time() + SPARE
        while (state := boat("GET", at)["sandbox"]["state"]) not in ("ready", "idle", "running"):
            if state in ("error", "archived", "cancelled") or time.time() > until:
                raise RuntimeError(f"The machine did not start: {state}")
            time.sleep(2)
        target = boat("POST", f"{at}/files/upload-url", {"path": f"{home}/in.tgz"})
        with open(incoming, "rb") as file:
            sent = urllib.request.Request(target["url"], data=file.read(), method="PUT")
            urllib.request.urlopen(sent, timeout=600).close()
        body = script(f"{home}/work", f"{home}/in.tgz", f"{home}/out.tgz")
        # A command that is waited for ends after ten minutes, so this one runs by itself and its
        # output is read from a file.
        wrapped = f"sh -c {shlex.quote(body)} > {home}/log 2>&1; echo $? > {home}/code"
        boat("POST", f"{at}/commands", {"command": wrapped, "env": job["env"], "detached": True})
        seen = 0
        until = time.time() + SECONDS
        while True:
            # Read whether it ended before the output, so that no last line is missed.
            ended = sh(f"cat {home}/code 2>/dev/null || true")["stdout"].strip()
            part = sh(f"tail -c +{seen + 1} {home}/log 2>/dev/null | head -c 200000 | base64 -w0")
            data = base64.b64decode(part["stdout"])
            seen += len(data)
            out(data)
            if len(data) == 200000:
                continue
            if ended:
                break
            if time.time() > until:
                say(f"Stopped after {MINUTES} minutes")
                return 124
            time.sleep(3)
        link = boat("POST", f"{at}/files/download-url", {"path": f"{home}/out.tgz"})
        with urllib.request.urlopen(link["url"], timeout=600) as answer:
            with open(outgoing, "wb") as file:
                file.write(answer.read())
        return int(ended)
    finally:
        boat("DELETE", at, headers={"X-Ascii-Confirm-Delete": machine})


def ssh_run(incoming, outgoing):
    settings = job["settings"]
    ssh = ["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=20", settings["host"]]
    # In the home folder, which the machines of a cluster usually share.
    folder = f"fihriya-runs/{job['name']}"

    def remote(command, **more):
        return subprocess.run([*ssh, command], check=True, **more)

    say(f"Sending the files to {settings['host']}")
    with open(incoming, "rb") as file:
        remote(f"umask 077; mkdir -p {folder} && cat > {folder}/in.tgz", stdin=file)
    names = "\n".join(f"export {key}={shlex.quote(value)}" for key, value in job["env"].items())
    root = f'"$HOME/{folder}"'
    body = "\n".join(
        [
            # The keys are read once and the file that brought them is gone before anything runs.
            f"rm -f {root}/run.sh",
            names,
            settings["setup"],
            script(root + "/work", root + "/in.tgz", root + "/out.tgz"),
        ]
    )
    remote(f"umask 077; cat > {folder}/run.sh", input=body.encode())
    launch = f"sh {folder}/run.sh"
    if settings["slurm"] is not None:
        gpu = f"--gres=gpu:{job['gpu']}" if job["gpu"] else ""
        launch = f"srun --time={MINUTES} {gpu} {settings['slurm']} {launch}"
    # The run ends when this connection does: over there, `cat` waits for that.
    watch = f"""exec 3<&0
if command -v setsid >/dev/null 2>&1; then setsid {launch} </dev/null & else set -m; {launch} </dev/null & fi
run=$!
( cat <&3; kill -TERM -$run 2>/dev/null || kill -TERM $run ) >/dev/null 2>&1 &
wait $run"""
    running = subprocess.Popen([*ssh, watch], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
    late = threading.Timer(SECONDS + (SPARE if settings["slurm"] is None else 86_400), running.stdin.close)
    late.daemon = True
    late.start()
    try:
        while chunk := running.stdout.read1(65536):
            out(chunk)
        code = running.wait()
        with open(outgoing, "wb") as file:
            subprocess.run([*ssh, f"cat {folder}/out.tgz"], stdout=file, check=False)
        return code
    finally:
        late.cancel()
        if running.poll() is None:
            running.stdin.close()
            try:
                running.wait(20)
            except subprocess.TimeoutExpired:
                running.kill()
        subprocess.run([*ssh, f"rm -rf {folder}"], check=False, stdin=subprocess.DEVNULL)


PLACES = {
    "modal": modal_run,
    "daytona": daytona_run,
    "hf-jobs": hf_jobs_run,
    "boat": boat_run,
    "ssh": ssh_run,
}


def main():
    with tempfile.TemporaryDirectory(prefix="fihriya-") as work:
        incoming, outgoing = os.path.join(work, "in.tgz"), os.path.join(work, "out.tgz")
        pack(incoming)
        code = PLACES[job["place"]](incoming, outgoing)
        if os.path.exists(outgoing) and os.path.getsize(outgoing) > 0:
            unpack(outgoing)
        else:
            say("No results came back")
        return code


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as error:
        say(f"{type(error).__name__}: {error}")
        sys.exit(98)
