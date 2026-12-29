import {
  readPaperDocument,
  SOURCE_BLOCK,
  writePaperDocument,
} from "@fihriya/client-runtime/paper-document";
import type { EnvironmentId, ProjectId } from "@fihriya/contracts/baseSchemas";
import type { ResearchRemark } from "@fihriya/contracts/research";
import { Extension, type JSONContent, Node } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import {
  type Editor,
  EditorContent,
  NodeViewWrapper,
  type NodeViewProps,
  ReactNodeViewRenderer,
  useEditor,
  useEditorState,
} from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { T, useGT } from "gt-react";
import {
  BoldIcon,
  Heading1Icon,
  Heading2Icon,
  Heading3Icon,
  ItalicIcon,
  ListIcon,
  ListOrderedIcon,
  MessageSquarePlusIcon,
  QuoteIcon,
  Redo2Icon,
  SigmaIcon,
  Table2Icon,
  Undo2Icon,
} from "lucide-react";
import {
  createContext,
  type ReactNode,
  use,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";

import { cn } from "../../lib/utils";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import {
  changeFileSaveSession,
  dropFileDraft,
  saveOverChangedFile,
  useFileSaveSession,
} from "../files/fileSaveSessions";
import { setProjectFileQueryData } from "../files/projectFilesQueryState";
import { Button } from "../ui/button";
import { ExportMenu } from "./ExportMenu";
import { PaperMarkdown, PaperPage } from "./PaperPage";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Textarea } from "../ui/textarea";
import { Pagination } from "./pagination";
import { type RemarkAnchor, RemarkPopup } from "./RemarkPopup";
import type { useRemarks } from "./remarks";

// Long enough for a thought, short enough that a version says one thing.
const VERSION_AFTER_MS = 20_000;
// The file is written half a second after the last key.
const SAVED_AFTER_MS = 1_500;
const NEW_TABLE = "| Column | Column |\n| --- | --- |\n|  |  |";
const NEW_EQUATION = "$$\ny = x\n$$";
const onPendingChange = () => {};

const PaperFileContext = createContext<{
  readonly cwd: string;
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
} | null>(null);

/** Ties each block to the text it was read from, so an untouched one is written back as it was. */
const Origins = Extension.create({
  name: "paperOrigins",
  addGlobalAttributes: () => [
    {
      types: [
        "paragraph",
        "heading",
        "bulletList",
        "orderedList",
        "blockquote",
        "horizontalRule",
        SOURCE_BLOCK,
      ],
      attributes: { origin: { default: null, rendered: false, keepOnSplit: false } },
    },
  ],
});

const SourceBlock = Node.create({
  name: SOURCE_BLOCK,
  group: "block",
  atom: true,
  addAttributes: () => ({ source: { default: "", rendered: false } }),
  parseHTML: () => [{ tag: "div[data-paper-source]" }],
  renderHTML: () => ["div", { "data-paper-source": "" }],
  addNodeView: () => ReactNodeViewRenderer(SourceBlockView),
});

/** A table, an equation or another block that is shown as it will look and edited as Markdown. */
function SourceBlockView({ node, editor, updateAttributes, deleteNode, selected }: NodeViewProps) {
  const gt = useGT();
  const file = use(PaperFileContext);
  const source = String(node.attrs.source);
  const [text, setText] = useState<string | null>(null);
  const finish = () => {
    if (text === null) return;
    if (text.trim() === "") return deleteNode();
    if (text !== source) updateAttributes({ source: text });
    setText(null);
  };
  // These say something to Markdown and show nothing by themselves.
  const invisible = /^(?:\[[^\]]+\]:|<!--)/.test(source);
  return (
    <NodeViewWrapper
      className={cn(
        "group/source relative rounded-lg",
        selected && "ring-2 ring-ring/40 ring-offset-4 ring-offset-background",
      )}
      contentEditable={false}
    >
      {text !== null ? (
        <Textarea
          autoFocus
          rows={Math.min(16, text.split("\n").length + 1)}
          value={text}
          aria-label={gt`Markdown source`}
          onChange={(event) => setText(event.currentTarget.value)}
          onBlur={finish}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === "Escape") setText(null);
          }}
        />
      ) : (
        <>
          {invisible || file === null ? (
            <pre className="text-xs whitespace-pre-wrap text-muted-foreground">{source}</pre>
          ) : (
            <PaperMarkdown text={source} {...file} />
          )}
          {editor.isEditable ? (
            <span // Waits for the pointer to rest, so that it does not blink while the paper scrolls by.
              className="absolute top-1 right-1 opacity-0 transition-opacity group-hover/source:opacity-100 group-hover/source:delay-300 focus-within:opacity-100"
            >
              <Button size="xs" variant="outline" onClick={() => setText(source)}>
                <T>Edit source</T>
              </Button>
            </span>
          ) : null}
        </>
      )}
    </NodeViewWrapper>
  );
}

const remarksKey = new PluginKey<DecorationSet>("paperRemarks");

/** Marks the first place in the text that a remark quotes. A passage that was rewritten has none. */
function remarkDecorations(doc: ProseMirrorNode, remarks: ReadonlyArray<ResearchRemark>) {
  const found: Decoration[] = [];
  for (const remark of remarks) {
    const quote = remark.quote.split("\n")[0]!.trim();
    if (remark.resolved || quote === "") continue;
    let done = false;
    doc.descendants((node, pos) => {
      if (done || !node.isTextblock) return !done;
      // One character for each leaf keeps offsets and positions the same.
      const at = node.textBetween(0, node.content.size, undefined, "\n").indexOf(quote);
      if (at < 0) return false;
      done = true;
      found.push(
        Decoration.inline(pos + 1 + at, pos + 1 + at + quote.length, {
          "data-remark": remark.id,
          class: "cursor-pointer rounded-xs border-b-2 border-warning bg-warning/20",
        }),
      );
      return false;
    });
  }
  return DecorationSet.create(doc, found);
}

const RemarkMarks = Extension.create({
  name: "paperRemarks",
  addProseMirrorPlugins: () => [
    new Plugin<DecorationSet>({
      key: remarksKey,
      state: {
        init: () => DecorationSet.empty,
        apply: (transaction, marks) => {
          const remarks = transaction.getMeta(remarksKey) as
            | ReadonlyArray<ResearchRemark>
            | undefined;
          return remarks === undefined
            ? marks.map(transaction.mapping, transaction.doc)
            : remarkDecorations(transaction.doc, remarks);
        },
      },
      props: { decorations: (state) => remarksKey.getState(state) },
    }),
  ],
});

const EXTENSIONS = [
  StarterKit.configure({
    codeBlock: false,
    underline: false,
    link: { openOnClick: false, autolink: false, linkOnPaste: true },
  }),
  Origins,
  SourceBlock,
  RemarkMarks,
  Pagination,
];

const contentOf = (nodes: ReturnType<typeof readPaperDocument>["nodes"]): JSONContent => ({
  type: "doc",
  content: nodes.length > 0 ? (structuredClone(nodes) as JSONContent[]) : [{ type: "paragraph" }],
});

/** The manuscript as a page to write on. Every edit is saved, and kept as a version of its own. */
export function PaperEditor({
  environmentId,
  projectId,
  cwd,
  file,
  contents,
  changedOnDisk,
  locked,
  remarks,
}: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly cwd: string;
  readonly file: string;
  readonly contents: string;
  /** Somebody else wrote the file while the researcher was editing. */
  readonly changedOnDisk: boolean;
  /** The author is writing in it now. */
  readonly locked: boolean;
  readonly remarks: ReturnType<typeof useRemarks>;
}) {
  const gt = useGT();
  const target = { environmentId, cwd, relativePath: file };
  useFileSaveSession(target, onPendingChange);
  const saveEdits = useAtomCommand(serverEnvironment.saveResearchEdits, { reportFailure: false });
  const [opened] = useState(() => readPaperDocument(contents));
  const paper = useRef(opened);
  // The file's text as the editor holds it, to tell a change made here from one made elsewhere.
  const shown = useRef(contents);
  const versionTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [unsafe, setUnsafe] = useState(false);
  const [writing, setWriting] = useState<{
    readonly anchor: RemarkAnchor;
    readonly quote: string;
    readonly remark?: ResearchRemark | undefined;
  } | null>(null);

  const keepVersion = (delay: number) => {
    clearTimeout(versionTimer.current);
    versionTimer.current = setTimeout(() => {
      versionTimer.current = undefined;
      void saveEdits({ environmentId, input: { projectId, file } });
    }, delay);
  };

  const editor = useEditor({
    extensions: EXTENSIONS,
    content: contentOf(opened.nodes),
    editable: !locked,
    editorProps: {
      attributes: {
        class: "chat-markdown outline-none",
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": gt`The paper`,
      },
      handleClick: (_view, _pos, event) => {
        const mark = (event.target as Element).closest<HTMLElement>("[data-remark]");
        const remark = remarks.remarks.find(({ id }) => id === mark?.dataset.remark);
        if (mark === null || remark === undefined) return false;
        setWriting({
          anchor: { getBoundingClientRect: () => mark.getBoundingClientRect() },
          quote: remark.quote,
          remark,
        });
        return true;
      },
    },
    onCreate: ({ editor: created }) => {
      // What the editor cannot hold must never be saved over the file.
      setUnsafe(
        writePaperDocument(paper.current, created.getJSON().content ?? []) !== shown.current,
      );
    },
    onUpdate: ({ editor: updated }) => {
      if (!updated.isEditable) return;
      const next = writePaperDocument(paper.current, updated.getJSON().content ?? []);
      if (next === shown.current) return;
      setProjectFileQueryData(environmentId, cwd, file, next, shown.current);
      shown.current = next;
      changeFileSaveSession(target, next);
      keepVersion(VERSION_AFTER_MS);
    },
  });

  const markedKey = JSON.stringify(remarks.remarks.filter((remark) => remark.file === file));
  const markRemarks = useEffectEvent(() => {
    editor.view.dispatch(
      editor.state.tr.setMeta(remarksKey, JSON.parse(markedKey)).setMeta("addToHistory", false),
    );
  });
  // oxlint-disable-next-line fihriya/no-unreasoned-state-sync -- the editor owns its document, so text that an agent or another window wrote is loaded into it
  useEffect(() => {
    if (contents === shown.current) return;
    paper.current = readPaperDocument(contents);
    shown.current = contents;
    editor.commands.setContent(contentOf(paper.current.nodes), { emitUpdate: false });
    setUnsafe(writePaperDocument(paper.current, editor.getJSON().content ?? []) !== contents);
    markRemarks();
  }, [contents, editor]);
  const editable = !locked && !unsafe && !changedOnDisk;
  // oxlint-disable-next-line fihriya/no-unreasoned-state-sync -- the editor holds whether it takes input, outside React
  useEffect(() => {
    editor.setEditable(editable, false);
  }, [editable, editor]);
  // oxlint-disable-next-line fihriya/no-unreasoned-state-sync -- marks live in the editor's own state, which is told when the remarks change
  useEffect(() => {
    if (markedKey !== "") markRemarks();
  }, [markedKey]);
  // oxlint-disable-next-line fihriya/no-unreasoned-state-sync -- leaving the page keeps what was written as a version, once the file is saved
  useEffect(
    () => () => {
      if (versionTimer.current === undefined) return;
      clearTimeout(versionTimer.current);
      setTimeout(
        () => void saveEdits({ environmentId, input: { projectId, file } }),
        SAVED_AFTER_MS,
      );
    },
    [environmentId, file, projectId, saveEdits],
  );

  const remarkOnSelection = () => {
    const { from, to } = editor.state.selection;
    const quote = editor.state.doc.textBetween(from, to, "\n", "\n").trim();
    if (quote === "") return;
    setWriting({
      quote: quote.slice(0, 8000),
      anchor: {
        getBoundingClientRect: () => {
          const start = editor.view.coordsAtPos(from);
          const end = editor.view.coordsAtPos(to);
          return new DOMRect(start.left, start.top, 1, end.bottom - start.top);
        },
      },
    });
  };

  return (
    <PaperFileContext value={{ cwd, environmentId, projectId }}>
      <Toolbar editor={editor} editable={editable} onRemark={remarkOnSelection}>
        <ExportMenu
          environmentId={environmentId}
          projectId={projectId}
          read={() => shown.current}
        />
      </Toolbar>
      {locked || unsafe || changedOnDisk ? (
        <div
          role="status"
          className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border/60 px-4 py-2 text-xs text-muted-foreground"
        >
          <span className="min-w-0 flex-1">
            {changedOnDisk
              ? gt`The file changed while you were editing. Which text should stay?`
              : locked
                ? gt`The author is writing. You can edit when it has finished, and add remarks now.`
                : gt`This text cannot be edited here without changing its layout. Open it in Files.`}
          </span>
          {changedOnDisk ? (
            <>
              <Button size="xs" variant="outline" onClick={() => dropFileDraft(target)}>
                <T>The file's</T>
              </Button>
              <Button size="xs" onClick={() => saveOverChangedFile(target, onPendingChange)}>
                <T>Mine</T>
              </Button>
            </>
          ) : null}
        </div>
      ) : null}
      <PaperPage environmentId={environmentId} cwd={cwd}>
        <EditorContent editor={editor} />
      </PaperPage>
      {writing ? (
        <RemarkPopup
          key={writing.remark?.id ?? writing.quote}
          anchor={writing.anchor}
          remark={writing.remark}
          onSave={(note) =>
            writing.remark
              ? remarks.put({ ...writing.remark, note })
              : remarks.add({ file, page: null, quote: writing.quote, boxes: [] }, note)
          }
          onResolve={
            writing.remark
              ? () => remarks.put({ ...writing.remark!, resolved: !writing.remark!.resolved })
              : undefined
          }
          onDelete={writing.remark ? () => remarks.remove(writing.remark!.id) : undefined}
          onClose={() => setWriting(null)}
        />
      ) : null}
    </PaperFileContext>
  );
}

function Toolbar({
  editor,
  editable,
  onRemark,
  children,
}: {
  readonly editor: Editor;
  readonly editable: boolean;
  readonly onRemark: () => void;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      bold: current.isActive("bold"),
      italic: current.isActive("italic"),
      heading: current.isActive("heading") ? Number(current.getAttributes("heading").level) : 0,
      bullets: current.isActive("bulletList"),
      numbers: current.isActive("orderedList"),
      quote: current.isActive("blockquote"),
      undo: current.can().undo(),
      redo: current.can().redo(),
      selected: !current.state.selection.empty,
    }),
  });
  const run = (change: (chain: ReturnType<Editor["chain"]>) => ReturnType<Editor["chain"]>) => () =>
    void change(editor.chain().focus()).run();
  const insert = (source: string) =>
    run((chain) => chain.insertContent({ type: SOURCE_BLOCK, attrs: { source } }));
  const heading = (level: 1 | 2 | 3) => run((chain) => chain.toggleHeading({ level }));
  return (
    <div className="@container shrink-0 border-b border-border/60">
      <div
        role="toolbar"
        aria-label={gt`Formatting`}
        className="flex flex-wrap items-center gap-0.5 px-3 py-1"
      >
        <Tool label={gt`Undo`} disabled={!editable || !state.undo} onPress={run((c) => c.undo())}>
          <Undo2Icon />
        </Tool>
        <Tool label={gt`Redo`} disabled={!editable || !state.redo} onPress={run((c) => c.redo())}>
          <Redo2Icon />
        </Tool>
        <Divider />
        <Tool
          label={gt`Bold`}
          active={state.bold}
          disabled={!editable}
          onPress={run((c) => c.toggleBold())}
        >
          <BoldIcon />
        </Tool>
        <Tool
          label={gt`Italic`}
          active={state.italic}
          disabled={!editable}
          onPress={run((c) => c.toggleItalic())}
        >
          <ItalicIcon />
        </Tool>
        <Divider />
        <Tool
          label={gt`Title`}
          active={state.heading === 1}
          disabled={!editable}
          onPress={heading(1)}
        >
          <Heading1Icon />
        </Tool>
        <Tool
          label={gt`Section`}
          active={state.heading === 2}
          disabled={!editable}
          onPress={heading(2)}
        >
          <Heading2Icon />
        </Tool>
        <Tool
          label={gt`Subsection`}
          active={state.heading === 3}
          disabled={!editable}
          onPress={heading(3)}
        >
          <Heading3Icon />
        </Tool>
        <Divider />
        <Tool
          label={gt`Bullet list`}
          active={state.bullets}
          disabled={!editable}
          onPress={run((c) => c.toggleBulletList())}
        >
          <ListIcon />
        </Tool>
        <Tool
          label={gt`Numbered list`}
          active={state.numbers}
          disabled={!editable}
          onPress={run((c) => c.toggleOrderedList())}
        >
          <ListOrderedIcon />
        </Tool>
        <Tool
          label={gt`Quote`}
          active={state.quote}
          disabled={!editable}
          onPress={run((c) => c.toggleBlockquote())}
        >
          <QuoteIcon />
        </Tool>
        <Tool label={gt`Table`} disabled={!editable} onPress={insert(NEW_TABLE)}>
          <Table2Icon />
        </Tool>
        <Tool label={gt`Equation`} disabled={!editable} onPress={insert(NEW_EQUATION)}>
          <SigmaIcon />
        </Tool>
        <Button
          size="xs"
          variant="ghost"
          className="ml-auto"
          disabled={!state.selected}
          onMouseDown={(event) => event.preventDefault()}
          onClick={onRemark}
        >
          <MessageSquarePlusIcon />
          <span className="sr-only @lg:not-sr-only">
            <T>Remark</T>
          </span>
        </Button>
        {children}
      </div>
    </div>
  );
}

const Divider = () => <span aria-hidden className="mx-1 h-4 w-px shrink-0 bg-border" />;

function Tool({
  label,
  active,
  disabled,
  onPress,
  children,
}: {
  readonly label: string;
  readonly active?: boolean;
  readonly disabled: boolean;
  readonly onPress: () => void;
  readonly children: ReactNode;
}) {
  return (
    <SharedTooltipTrigger
      side="bottom"
      label={label}
      render={
        <Button
          size="icon-xs"
          variant={active ? "secondary" : "ghost-muted"}
          aria-label={label}
          {...(active === undefined ? {} : { "aria-pressed": active })}
          disabled={disabled}
          // Focus stays in the text, with its selection.
          onMouseDown={(event) => event.preventDefault()}
          onClick={onPress}
        >
          {children}
        </Button>
      }
    />
  );
}
