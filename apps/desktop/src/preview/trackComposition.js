(() => {
  const finish = () => {
    globalThis.__fihriyaPreviewComposition?.resolve();
    delete globalThis.__fihriyaPreviewComposition;
  };
  document.addEventListener(
    "compositionstart",
    () => {
      finish();
      globalThis.__fihriyaPreviewComposition = Promise.withResolvers();
    },
    true,
  );
  document.addEventListener("compositionend", finish, true);
  document.addEventListener("blur", finish, true);
})();
