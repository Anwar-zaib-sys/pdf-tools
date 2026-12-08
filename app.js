import * as pdfjsLib from "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs";

pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";

const { PDFDocument } = window.PDFLib;
const state = {
  mergeFiles: [],
  removeFile: null,
  removePdf: null,
  removedPages: new Set(),
  compressFiles: [],
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const formatBytes = (bytes) => {
  if (!Number.isFinite(bytes) || bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / 1024 ** index).toFixed(index ? 1 : 0)} ${units[index]}`;
};
const safeName = (name, suffix) => `${name.replace(/\.pdf$/i, "")}${suffix}.pdf`;
const DEFAULT_OUTPUT_NAME = "Resolution of complaints Gujar khan";
const sanitizeBaseName = (raw, fallback = DEFAULT_OUTPUT_NAME) => {
  const cleaned = (raw || "")
    .replace(/\.(pdf|zip)$/i, "")
    .replace(/[\\/:*?\"<>|\u0000-\u001F]/g, "-")
    .replace(/[. ]+$/g, "")
    .trim();
  return cleaned || fallback;
};

function toast(message, type = "normal") {
  const element = $("#toast");
  element.textContent = message;
  element.className = `toast show ${type === "error" ? "error" : ""}`;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => element.classList.remove("show"), 3600);
}

function setBusy(show, title = "Working on your PDF…", detail = "This can take a moment.", percent = 6) {
  $("#busy").hidden = !show;
  $("#busy-title").textContent = title;
  $("#busy-detail").textContent = detail;
  $("#busy-progress").style.width = `${percent}%`;
}

function updateBusy(detail, percent) {
  $("#busy-detail").textContent = detail;
  $("#busy-progress").style.width = `${Math.max(6, Math.min(100, percent))}%`;
}

function downloadBytes(bytes, filename, mime = "application/pdf") {
  const blob = new Blob([bytes], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function validPdfFiles(fileList) {
  const files = [...fileList];
  const valid = files.filter((file) => file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf"));
  if (valid.length !== files.length) toast("Only PDF files can be used here.", "error");
  return valid;
}

function switchTool(tool) {
  $$(".tool-tab").forEach((tab) => {
    const selected = tab.dataset.tool === tool;
    tab.classList.toggle("active", selected);
    tab.setAttribute("aria-selected", String(selected));
  });
  $$(".tool-panel").forEach((panel) => {
    const selected = panel.id === `${tool}-panel`;
    panel.classList.toggle("active", selected);
    panel.hidden = !selected;
  });
}

function setupDropzone(name, onFiles, filter = validPdfFiles) {
  const zone = $(`[data-dropzone="${name}"]`);
  const input = $(`#${name}-input`);
  zone.addEventListener("click", () => input.click());
  zone.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") { event.preventDefault(); input.click(); }
  });
  input.addEventListener("change", () => { onFiles(filter(input.files)); input.value = ""; });
  ["dragenter", "dragover"].forEach((eventName) => zone.addEventListener(eventName, (event) => {
    event.preventDefault(); zone.classList.add("dragover");
  }));
  ["dragleave", "drop"].forEach((eventName) => zone.addEventListener(eventName, (event) => {
    event.preventDefault(); zone.classList.remove("dragover");
  }));
  zone.addEventListener("drop", (event) => onFiles(filter(event.dataTransfer.files)));
}

async function inspectPdf(file) {
  const buffer = await file.arrayBuffer();
  const structure = await PDFDocument.load(buffer.slice(0), { ignoreEncryption: true });
  const previewDocument = await pdfjsLib.getDocument({ data: new Uint8Array(buffer) }).promise;
  const firstPage = await previewDocument.getPage(1);
  const natural = firstPage.getViewport({ scale: 1 });
  const viewport = firstPage.getViewport({ scale: Math.min(1, 190 / natural.width) });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const context = canvas.getContext("2d", { alpha: false });
  context.fillStyle = "white";
  context.fillRect(0, 0, canvas.width, canvas.height);
  await firstPage.render({ canvasContext: context, viewport }).promise;
  firstPage.cleanup();
  const thumbnail = canvas.toDataURL("image/jpeg", .8);
  await previewDocument.destroy();
  return { pageCount: structure.getPageCount(), thumbnail };
}

async function addMergeFiles(files) {
  if (!files.length) return;
  setBusy(true, "Reading PDFs…", "Checking page counts.", 20);
  try {
    for (const file of files) {
      updateBusy(`Preparing preview for ${file.name}`, 20 + state.mergeFiles.length * 8);
      const { pageCount, thumbnail } = await inspectPdf(file);
      state.mergeFiles.push({ id: crypto.randomUUID(), file, pageCount, thumbnail });
    }
    renderMergeList();
  } catch (error) {
    console.error(error);
    toast("One of those PDFs could not be opened. It may be encrypted or damaged.", "error");
  } finally { setBusy(false); }
}

function renderMergeList() {
  const list = $("#merge-list");
  list.innerHTML = "";
  state.mergeFiles.forEach((item, index) => {
    const row = document.createElement("div");
    row.className = "file-row";
    row.draggable = true;
    row.dataset.id = item.id;
    row.innerHTML = `<span class="drag-handle" title="Drag to change position" aria-hidden="true"><i data-lucide="grip-vertical"></i></span><span class="merge-preview"><img src="${item.thumbnail}" alt="First page of ${escapeHtml(item.file.name)}" /><span class="order-badge">${index + 1}</span></span><span class="file-meta"><strong title="${escapeHtml(item.file.name)}">${escapeHtml(item.file.name)}</strong><span class="muted">${item.pageCount} page${item.pageCount === 1 ? "" : "s"}</span></span><span class="muted">${formatBytes(item.file.size)}</span><span class="row-actions"><button class="icon-button move-up" aria-label="Move ${escapeHtml(item.file.name)} up" ${index === 0 ? "disabled" : ""}><i data-lucide="chevron-up"></i></button><button class="icon-button move-down" aria-label="Move ${escapeHtml(item.file.name)} down" ${index === state.mergeFiles.length - 1 ? "disabled" : ""}><i data-lucide="chevron-down"></i></button><button class="icon-button remove-merge" aria-label="Remove ${escapeHtml(item.file.name)}"><i data-lucide="x"></i></button></span>`;
    row.querySelector(".remove-merge").addEventListener("click", () => {
      state.mergeFiles = state.mergeFiles.filter((entry) => entry.id !== item.id);
      renderMergeList();
    });
    row.querySelector(".move-up").addEventListener("click", () => moveMergeFile(index, index - 1));
    row.querySelector(".move-down").addEventListener("click", () => moveMergeFile(index, index + 1));
    row.addEventListener("dragstart", (event) => {
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", item.id);
      requestAnimationFrame(() => row.classList.add("dragging"));
    });
    row.addEventListener("dragend", () => {
      row.classList.remove("dragging");
      $$(".file-row", list).forEach((entry) => entry.classList.remove("drop-before", "drop-after"));
      syncMergeOrder();
      renderMergeList();
    });
    row.addEventListener("dragover", (event) => {
      event.preventDefault(); event.dataTransfer.dropEffect = "move";
      const dragging = $(".file-row.dragging");
      if (!dragging || dragging === row) return;
      const rect = row.getBoundingClientRect();
      const before = event.clientY < rect.top + rect.height / 2;
      $$(".file-row", list).forEach((entry) => entry.classList.remove("drop-before", "drop-after"));
      row.classList.add(before ? "drop-before" : "drop-after");
      list.insertBefore(dragging, before ? row : row.nextSibling);
    });
    row.addEventListener("drop", (event) => { event.preventDefault(); syncMergeOrder(); });
    list.appendChild(row);
  });
  const count = state.mergeFiles.length;
  updateMergeSummary();
}

function estimateMergedSize(totalBytes, totalPages, compressionMode = "none") {
  if (totalBytes <= 0) return "--";
  if (compressionMode === "none") {
    return `~${formatBytes(totalBytes)}`;
  }
  let ratio = 1;
  let typicalPerPage = 160 * 1024;
  if (compressionMode === "light") {
    ratio = 0.65;
    typicalPerPage = 175 * 1024;
  } else if (compressionMode === "balanced") {
    ratio = 0.42;
    typicalPerPage = 95 * 1024;
  } else if (compressionMode === "strong") {
    ratio = 0.22;
    typicalPerPage = 50 * 1024;
  }
  const fromRatio = totalBytes * ratio;
  const fromPages = totalPages > 0 ? totalPages * typicalPerPage : fromRatio;
  const estBytes = Math.max(15 * 1024, Math.round(Math.min(fromRatio, fromPages * 1.25)));
  return `~${formatBytes(estBytes)}`;
}

function updateMergeSummary() {
  const count = state.mergeFiles.length;
  const totalBytes = state.mergeFiles.reduce((sum, item) => sum + (item.file?.size || 0), 0);
  const totalPages = state.mergeFiles.reduce((sum, item) => sum + (item.pageCount || 0), 0);
  const compressionMode = $("input[name='merge-compression']:checked")?.value || "none";
  const estSizeStr = estimateMergedSize(totalBytes, totalPages, compressionMode);

  $("#merge-count").textContent = `${count} file${count === 1 ? "" : "s"}${count > 0 ? ` · ${totalPages} page${totalPages === 1 ? "" : "s"}` : ""}`;
  $("#merge-run").disabled = count < 2;
  $("#merge-work").classList.toggle("hidden", count === 0);
  $("[data-dropzone='merge']").classList.toggle("hidden", count > 0);

  const estSizeEl = $("#merge-est-size");
  if (estSizeEl) estSizeEl.textContent = estSizeStr;

  const totalPagesEl = $("#merge-total-pages");
  if (totalPagesEl) totalPagesEl.textContent = `${totalPages} page${totalPages === 1 ? "" : "s"}`;

  const totalDocsEl = $("#merge-total-docs");
  if (totalDocsEl) totalDocsEl.textContent = `${count} file${count === 1 ? "" : "s"}`;

  const mergeRunBtn = $("#merge-run");
  if (mergeRunBtn) {
    if (compressionMode !== "none") {
      mergeRunBtn.innerHTML = `<i data-lucide="combine"></i>Merge &amp; Compress PDFs`;
    } else {
      mergeRunBtn.innerHTML = `<i data-lucide="combine"></i>Merge PDFs`;
    }
  }

  window.lucide?.createIcons();
}

function moveMergeFile(fromIndex, toIndex) {
  if (toIndex < 0 || toIndex >= state.mergeFiles.length || fromIndex === toIndex) return;
  const [moved] = state.mergeFiles.splice(fromIndex, 1);
  state.mergeFiles.splice(toIndex, 0, moved);
  renderMergeList();
}

function syncMergeOrder() {
  const ids = $$("#merge-list .file-row").map((row) => row.dataset.id);
  state.mergeFiles.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
}

async function mergePdfs() {
  if (state.mergeFiles.length < 2) return;
  const compressionMode = $("input[name='merge-compression']:checked")?.value || "none";
  const isCompressed = compressionMode !== "none";

  setBusy(
    true,
    isCompressed ? "Merging & Compressing PDFs…" : "Merging PDFs…",
    "Preparing documents.",
    6
  );
  try {
    syncMergeOrder();
    const output = await PDFDocument.create();
    for (let index = 0; index < state.mergeFiles.length; index++) {
      const item = state.mergeFiles[index];
      updateBusy(`Adding ${item.file.name}`, 8 + (index / state.mergeFiles.length) * (isCompressed ? 35 : 78));
      const source = await PDFDocument.load(await item.file.arrayBuffer(), { ignoreEncryption: true });
      const pages = await output.copyPages(source, source.getPageIndices());
      pages.forEach((page) => output.addPage(page));
    }
    output.setTitle("Merged PDF");
    output.setProducer("PDF Bench");

    let finalBytes = await output.save({ useObjectStreams: true });

    if (isCompressed) {
      const settings = {
        light: { scale: 1.45, quality: .82 },
        balanced: { scale: 1.15, quality: .68 },
        strong: { scale: .88, quality: .5 },
      }[compressionMode];

      updateBusy(`Compressing merged PDF (${compressionMode})…`, 46);
      finalBytes = await compressPdfData(finalBytes, settings, (pageNumber, pageTotal) => {
        updateBusy(`Compressing merged page ${pageNumber} of ${pageTotal} (${compressionMode})`, 46 + (pageNumber / pageTotal) * 46);
      });
    }

    updateBusy("Creating your download…", 95);
    const filename = getMergeOutputName();
    downloadBytes(finalBytes, filename, "application/pdf");
    toast(`Merged${isCompressed ? " & compressed" : ""} PDF downloaded (${formatBytes(finalBytes.byteLength)}).`);
  } catch (error) {
    console.error(error);
    toast("The PDFs could not be merged. Password-protected files are not supported.", "error");
  } finally {
    setBusy(false);
  }
}

function getMergeOutputName() {
  const input = $("#merge-output-name");
  const base = sanitizeBaseName(input.value);
  input.value = base;
  return `${base}.pdf`;
}

function getRemoveOutputName() {
  const input = $("#remove-output-name");
  const base = sanitizeBaseName(input.value);
  input.value = base;
  return `${base}.pdf`;
}

function getCompressOutputName() {
  const input = $("#compress-output-name");
  const isMultiple = state.compressFiles.length > 1;
  const ext = isMultiple ? ".zip" : ".pdf";
  const base = sanitizeBaseName(input.value);
  input.value = base;
  return `${base}${ext}`;
}

async function loadRemoveFile(files) {
  if (!files.length) return;
  state.removeFile = files[0];
  state.removedPages.clear();
  setBusy(true, "Opening PDF…", "Preparing page previews.", 8);
  try {
    const bytes = new Uint8Array(await state.removeFile.arrayBuffer());
    state.removePdf = await pdfjsLib.getDocument({ data: bytes }).promise;
    $("#remove-name").textContent = state.removeFile.name;
    $("[data-dropzone='remove']").classList.add("hidden");
    $("#remove-work").classList.remove("hidden");
    const grid = $("#page-grid");
    grid.innerHTML = "";
    for (let pageNumber = 1; pageNumber <= state.removePdf.numPages; pageNumber++) {
      updateBusy(`Rendering page ${pageNumber} of ${state.removePdf.numPages}`, 8 + pageNumber / state.removePdf.numPages * 84);
      const card = document.createElement("button");
      card.type = "button";
      card.className = "page-card";
      card.dataset.page = String(pageNumber - 1);
      card.setAttribute("aria-pressed", "false");
      const canvas = document.createElement("canvas");
      const label = document.createElement("span");
      label.textContent = `Page ${pageNumber}`;
      card.append(canvas, label);
      grid.appendChild(card);
      const page = await state.removePdf.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 0.32 });
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
      card.addEventListener("click", () => toggleRemovedPage(pageNumber - 1, card));
    }
    updateRemoveSummary();
  } catch (error) {
    console.error(error); resetRemove(); toast("That PDF could not be opened. It may be encrypted or damaged.", "error");
  } finally { setBusy(false); }
}

function toggleRemovedPage(index, card) {
  if (state.removedPages.has(index)) state.removedPages.delete(index); else state.removedPages.add(index);
  card.classList.toggle("removed", state.removedPages.has(index));
  card.setAttribute("aria-pressed", String(state.removedPages.has(index)));
  updateRemoveSummary();
}

function updateRemoveSummary() {
  const total = state.removePdf?.numPages || 0;
  const removed = state.removedPages.size;
  $("#remove-summary").textContent = `${formatBytes(state.removeFile?.size || 0)} · ${total} pages · ${removed} selected for removal`;
  $("#remove-run").disabled = removed === 0 || removed >= total;
  $("#remove-clear").disabled = removed === 0;
  const allBtn = $("#remove-select-all");
  allBtn.disabled = total === 0 || removed === total;
  if (total > 0 && removed >= total) {
    $("#remove-summary").textContent += " · at least one page must remain";
  }
}

function setAllRemovedPages(selected) {
  const total = state.removePdf?.numPages || 0;
  state.removedPages.clear();
  if (selected) for (let i = 0; i < total; i++) state.removedPages.add(i);
  $$("#page-grid .page-card").forEach((card) => {
    card.classList.toggle("removed", selected);
    card.setAttribute("aria-pressed", String(selected));
  });
  updateRemoveSummary();
}

function resetRemove() {
  state.removeFile = null; state.removePdf = null; state.removedPages.clear();
  $("#page-grid").innerHTML = "";
  $("#remove-work").classList.add("hidden");
  $("[data-dropzone='remove']").classList.remove("hidden");
}

async function removePages() {
  if (!state.removeFile || !state.removedPages.size) return;
  setBusy(true, "Removing pages…", "Rebuilding your PDF.", 25);
  try {
    const source = await PDFDocument.load(await state.removeFile.arrayBuffer(), { ignoreEncryption: true });
    const keep = source.getPageIndices().filter((index) => !state.removedPages.has(index));
    const output = await PDFDocument.create();
    const pages = await output.copyPages(source, keep);
    pages.forEach((page) => output.addPage(page));
    output.setProducer("PDF Bench");
    updateBusy("Creating your download…", 90);
    const filename = getRemoveOutputName();
    downloadBytes(await output.save({ useObjectStreams: true }), filename);
    toast(`Downloaded with ${state.removedPages.size} page${state.removedPages.size === 1 ? "" : "s"} removed.`);
  } catch (error) {
    console.error(error); toast("The edited PDF could not be created.", "error");
  } finally { setBusy(false); }
}

function loadCompressFiles(files) {
  if (!files.length) return;
  const existing = new Set(state.compressFiles.map((item) => item.key));
  files.forEach((file) => {
    const key = `${file.name}-${file.size}-${file.lastModified}`;
    if (!existing.has(key)) {
      state.compressFiles.push({ id: crypto.randomUUID(), key, file });
      existing.add(key);
    }
  });
  renderCompressFiles();
}

function renderCompressFiles() {
  const list = $("#compress-list");
  list.innerHTML = "";
  state.compressFiles.forEach((item) => {
    const row = document.createElement("div");
    row.className = "compress-file-row";
    row.innerHTML = `<span class="pdf-badge">PDF</span><span class="file-meta"><strong title="${escapeHtml(item.file.name)}">${escapeHtml(item.file.name)}</strong><span class="muted">Ready to compress</span></span><span class="muted">${formatBytes(item.file.size)}</span><button class="icon-button" aria-label="Remove ${escapeHtml(item.file.name)}"><i data-lucide="x"></i></button>`;
    row.querySelector("button").addEventListener("click", () => {
      state.compressFiles = state.compressFiles.filter((entry) => entry.id !== item.id);
      renderCompressFiles();
    });
    list.appendChild(row);
  });
  const count = state.compressFiles.length;
  $("#compress-count").textContent = `${count} file${count === 1 ? "" : "s"} selected`;
  $("#compress-work").classList.toggle("hidden", count === 0);
  $("[data-dropzone='compress']").classList.toggle("hidden", count > 0);
  $("#compress-run").disabled = count === 0;

  const extEl = $("#compress-output-ext");
  if (extEl) extEl.textContent = count > 1 ? ".zip" : ".pdf";

  const runBtn = $("#compress-run");
  if (runBtn) {
    if (count > 1) {
      runBtn.innerHTML = `<i data-lucide="file-archive"></i>Compress PDFs &amp; download ZIP`;
    } else {
      runBtn.innerHTML = `<i data-lucide="file-down"></i>Compress &amp; download PDF`;
    }
  }
  window.lucide?.createIcons();
}

function resetCompress() {
  state.compressFiles = [];
  renderCompressFiles();
}

async function compressPdfs() {
  if (!state.compressFiles.length) return;
  const preset = $("input[name='quality']:checked").value;
  const settings = {
    light: { scale: 1.45, quality: .82 },
    balanced: { scale: 1.15, quality: .68 },
    strong: { scale: .88, quality: .5 },
  }[preset];
  const isMultiple = state.compressFiles.length > 1;
  setBusy(
    true,
    isMultiple ? "Compressing PDFs…" : "Compressing PDF…",
    isMultiple ? "Preparing the first document." : "Preparing the document.",
    4
  );
  try {
    if (isMultiple) {
      const zip = new window.JSZip();
      const usedNames = new Set();
      for (let fileIndex = 0; fileIndex < state.compressFiles.length; fileIndex++) {
        const { file } = state.compressFiles[fileIndex];
        updateBusy(`Opening ${file.name}`, 5 + (fileIndex / state.compressFiles.length) * 78);
        const result = await compressOnePdf(file, settings, (pageNumber, pageTotal) => {
          const fileProgress = (pageNumber / pageTotal) / state.compressFiles.length;
          updateBusy(`Compressing ${file.name} — page ${pageNumber} of ${pageTotal}`, 5 + (fileIndex / state.compressFiles.length + fileProgress) * 78);
        });
        zip.file(uniqueZipName(safeName(file.name, "-compressed"), usedNames), result);
      }
      updateBusy("Packaging compressed PDFs into a ZIP…", 88);
      const archive = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE", compressionOptions: { level: 6 } }, (metadata) => {
        updateBusy(`Creating ZIP — ${Math.round(metadata.percent)}%`, 88 + metadata.percent * .12);
      });
      const filename = getCompressOutputName();
      downloadBytes(archive, filename, "application/zip");
      toast(`${state.compressFiles.length} compressed PDFs downloaded in one ZIP.`);
    } else {
      const { file } = state.compressFiles[0];
      updateBusy(`Opening ${file.name}`, 10);
      const result = await compressOnePdf(file, settings, (pageNumber, pageTotal) => {
        updateBusy(`Compressing ${file.name} — page ${pageNumber} of ${pageTotal}`, 10 + (pageNumber / pageTotal) * 80);
      });
      updateBusy("Creating your download…", 95);
      const filename = getCompressOutputName();
      downloadBytes(result, filename, "application/pdf");
      toast("Compressed PDF downloaded.");
    }
  } catch (error) {
    console.error(error);
    toast(`The PDF${isMultiple ? "s" : ""} could not be compressed. Password-protected files are not supported.`, "error");
  } finally {
    setBusy(false);
  }
}

async function compressPdfData(bytes, settings, onProgress) {
  const sourceBytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const source = await pdfjsLib.getDocument({ data: sourceBytes }).promise;
  const output = await PDFDocument.create();
  output.setProducer("PDF Bench");
  for (let pageNumber = 1; pageNumber <= source.numPages; pageNumber++) {
    onProgress?.(pageNumber, source.numPages);
    const page = await source.getPage(pageNumber);
    const viewport = page.getViewport({ scale: settings.scale });
    const pageSize = page.getViewport({ scale: 1 });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const context = canvas.getContext("2d", { alpha: false });
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: context, viewport }).promise;
    const jpegBlob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", settings.quality));
    if (!jpegBlob) throw new Error("Image conversion failed");
    const jpeg = await output.embedJpg(await jpegBlob.arrayBuffer());
    const outputPage = output.addPage([pageSize.width, pageSize.height]);
    outputPage.drawImage(jpeg, { x: 0, y: 0, width: pageSize.width, height: pageSize.height });
    page.cleanup();
  }
  await source.destroy();
  return output.save({ useObjectStreams: true });
}

async function compressOnePdf(file, settings, onProgress) {
  return compressPdfData(await file.arrayBuffer(), settings, onProgress);
}

function uniqueZipName(filename, usedNames) {
  const stem = filename.replace(/\.pdf$/i, "");
  let candidate = filename;
  let counter = 2;
  while (usedNames.has(candidate.toLowerCase())) candidate = `${stem}-${counter++}.pdf`;
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

function escapeHtml(value) {
  return value.replace(/[&<>'"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[character]);
}

$$(".tool-tab").forEach((tab) => tab.addEventListener("click", () => switchTool(tab.dataset.tool)));
setupDropzone("merge", addMergeFiles);
setupDropzone("remove", loadRemoveFile);
setupDropzone("compress", loadCompressFiles);
$("#merge-add").addEventListener("click", () => $("#merge-input").click());
$("#merge-run").addEventListener("click", mergePdfs);
$("#merge-output-name").addEventListener("blur", getMergeOutputName);
$("#merge-output-name").addEventListener("focus", (event) => event.target.select(), { once: true });
$("#remove-reset").addEventListener("click", resetRemove);
$("#remove-run").addEventListener("click", removePages);
$("#remove-select-all").addEventListener("click", () => setAllRemovedPages(true));
$("#remove-clear").addEventListener("click", () => setAllRemovedPages(false));
$("#remove-output-name").addEventListener("blur", getRemoveOutputName);
$("#remove-output-name").addEventListener("focus", (event) => event.target.select(), { once: true });
$("#compress-reset").addEventListener("click", resetCompress);
$("#compress-add").addEventListener("click", () => $("#compress-input").click());
$("#compress-run").addEventListener("click", compressPdfs);
$("#compress-output-name").addEventListener("blur", getCompressOutputName);
$("#compress-output-name").addEventListener("focus", (event) => event.target.select(), { once: true });
$$(`input[name="quality"]`).forEach((input) => input.addEventListener("change", () => {
  $$(".quality-card").forEach((card) => card.classList.toggle("selected", card.contains($("input[name='quality']:checked"))));
}));
$$(`input[name="merge-compression"]`).forEach((input) => input.addEventListener("change", () => {
  $$(".comp-radio").forEach((card) => card.classList.toggle("selected", card.contains($("input[name='merge-compression']:checked"))));
  updateMergeSummary();
}));
window.lucide?.createIcons();

/* ---------- PDF to Word (DOCX) ---------- */
state.docxFile = null;
state.docxPages = 0;

const xmlEscape = (text) => text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");

async function loadDocxFile(files) {
  if (!files.length) return;
  const file = files[0];
  setBusy(true, "Opening PDF…", "Reading page count.", 30);
  try {
    const doc = await pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    state.docxFile = file;
    state.docxPages = doc.numPages;
    await doc.destroy();
    $("#docx-name").textContent = file.name;
    $("#docx-meta").textContent = `${formatBytes(file.size)} · ${state.docxPages} page${state.docxPages === 1 ? "" : "s"}`;
    $("#docx-summary").textContent = "1 file ready to convert";
    $("[data-dropzone='docx']").classList.add("hidden");
    $("#docx-work").classList.remove("hidden");
    window.lucide?.createIcons();
  } catch (error) {
    console.error(error);
    toast("That PDF could not be opened. It may be encrypted or damaged.", "error");
  } finally { setBusy(false); }
}

function resetDocx() {
  state.docxFile = null;
  state.docxPages = 0;
  $("#docx-work").classList.add("hidden");
  $("[data-dropzone='docx']").classList.remove("hidden");
}

function getDocxOutputName() {
  const input = $("#docx-output-name");
  const base = sanitizeBaseName(input.value.replace(/\.docx$/i, ""));
  input.value = base;
  return `${base}.docx`;
}

// Turn pdf.js text items of one page into paragraphs of { text, size }.
function buildParagraphs(items) {
  const entries = items
    .filter((item) => item.str !== undefined && item.transform)
    .map((item) => ({
      str: item.str,
      x: item.transform[4],
      y: item.transform[5],
      size: Math.abs(item.transform[3]) || item.height || 11,
      width: item.width || 0,
      eol: item.hasEOL,
    }));
  // Group into lines by baseline.
  const lines = [];
  entries.forEach((entry) => {
    if (!entry.str.trim()) return;
    const line = lines.find((l) => Math.abs(l.y - entry.y) < Math.max(2, entry.size * 0.45));
    if (line) line.items.push(entry); else lines.push({ y: entry.y, items: [entry] });
  });
  lines.sort((a, b) => b.y - a.y);
  lines.forEach((line) => {
    line.items.sort((a, b) => a.x - b.x);
    let text = "";
    let prev = null;
    line.items.forEach((item) => {
      if (prev) {
        const gap = item.x - (prev.x + prev.width);
        if (gap > item.size * 0.15 && !text.endsWith(" ") && !item.str.startsWith(" ")) text += " ";
      }
      text += item.str;
      prev = item;
    });
    line.text = text.trim();
    line.size = Math.max(...line.items.map((i) => i.size));
    line.x = line.items[0].x;
  });
  // Merge lines into paragraphs by vertical gap.
  const paragraphs = [];
  let current = null;
  let lastLine = null;
  lines.forEach((line) => {
    if (!line.text) return;
    const gap = lastLine ? lastLine.y - line.y : Infinity;
    const sameBlock = lastLine && gap < lastLine.size * 1.7 && Math.abs(line.size - lastLine.size) < 1.5;
    if (current && sameBlock) {
      current.text += (current.text.endsWith("-") ? "" : " ") + line.text;
    } else {
      current = { text: line.text, size: line.size, indent: line.x };
      paragraphs.push(current);
    }
    lastLine = line;
  });
  return paragraphs;
}

async function pageToJpeg(page, targetWidthPx = 1400) {
  const natural = page.getViewport({ scale: 1 });
  const scale = Math.min(2.5, targetWidthPx / natural.width);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const context = canvas.getContext("2d", { alpha: false });
  context.fillStyle = "white";
  context.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: context, viewport }).promise;
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  if (!blob) throw new Error("Image conversion failed");
  return { bytes: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height };
}

async function convertPdfToDocx(file, onProgress) {
  const source = await pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const body = [];
  const images = [];
  let pageW = 612, pageH = 792;
  for (let n = 1; n <= source.numPages; n++) {
    onProgress(n, source.numPages);
    const page = await source.getPage(n);
    const size = page.getViewport({ scale: 1 });
    if (n === 1) { pageW = size.width; pageH = size.height; }
    const content = await page.getTextContent();
    const paragraphs = buildParagraphs(content.items);
    const charCount = paragraphs.reduce((sum, p) => sum + p.text.length, 0);
    if (charCount < 10) {
      // Scanned / image-only page: embed it as a picture.
      const img = await pageToJpeg(page);
      const index = images.length + 1;
      images.push({ id: `rIdImg${index}`, name: `page${index}.jpg`, bytes: img.bytes });
      const maxW = pageW - 72, maxH = pageH - 72;
      const ratio = Math.min(maxW / img.width, maxH / img.height);
      const cx = Math.round(img.width * ratio * 12700), cy = Math.round(img.height * ratio * 12700);
      body.push(`<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${index}" name="Page ${n}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${index}" name="${images[index - 1].name}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${images[index - 1].id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`);
    } else {
      const minX = Math.min(...paragraphs.map((p) => p.indent));
      paragraphs.forEach((p) => {
        const halfPts = Math.max(16, Math.min(72, Math.round(p.size * 2)));
        const indent = Math.max(0, Math.min(Math.round((p.indent - minX) * 20), 4000));
        body.push(`<w:p><w:pPr><w:spacing w:after="120"/>${indent > 200 ? `<w:ind w:left="${indent}"/>` : ""}</w:pPr><w:r><w:rPr><w:sz w:val="${halfPts}"/></w:rPr><w:t xml:space="preserve">${xmlEscape(p.text)}</w:t></w:r></w:p>`);
      });
    }
    if (n < source.numPages) body.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
    page.cleanup();
  }
  await source.destroy();

  const ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"';
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${ns}><w:body>${body.join("")}<w:sectPr><w:pgSz w:w="${Math.round(pageW * 20)}" w:h="${Math.round(pageH * 20)}"/><w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720" w:header="360" w:footer="360" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const zip = new window.JSZip();
  zip.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`);
  zip.file("_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
  zip.file("word/_rels/document.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${images.map((i) => `<Relationship Id="${i.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${i.name}"/>`).join("")}</Relationships>`);
  zip.file("word/document.xml", documentXml);
  images.forEach((i) => zip.file(`word/media/${i.name}`, i.bytes));
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
}

async function runDocxConversion() {
  if (!state.docxFile) return;
  setBusy(true, "Converting to Word…", "Reading the first page.", 5);
  try {
    const bytes = await convertPdfToDocx(state.docxFile, (n, total) => updateBusy(`Converting page ${n} of ${total}`, 5 + (n / total) * 88));
    updateBusy("Creating your download…", 97);
    downloadBytes(bytes, getDocxOutputName(), "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    toast(`Word document downloaded (${formatBytes(bytes.byteLength)}).`);
  } catch (error) {
    console.error(error);
    toast("The PDF could not be converted. Password-protected files are not supported.", "error");
  } finally { setBusy(false); }
}

setupDropzone("docx", loadDocxFile);
$("#docx-reset").addEventListener("click", resetDocx);
$("#docx-run").addEventListener("click", runDocxConversion);
$("#docx-output-name").addEventListener("blur", getDocxOutputName);
window.lucide?.createIcons();

/* ---------- Image to PDF ---------- */
state.imgFiles = [];

function loadImgFiles(files) {
  const images = files.filter((f) => f.type.startsWith("image/") || /\.(jpe?g|png|webp|gif|bmp)$/i.test(f.name));
  if (images.length !== files.length) toast("Only image files can be used here.", "error");
  images.forEach((file) => state.imgFiles.push({ id: crypto.randomUUID(), file, url: URL.createObjectURL(file) }));
  renderImgList();
}

function renderImgList() {
  const list = $("#img-list");
  list.innerHTML = "";
  const total = state.imgFiles.length;
  state.imgFiles.forEach((item, index) => {
    const row = document.createElement("div");
    row.className = "img-file-row";
    row.innerHTML = `<span class="img-index">${index + 1}</span><img class="img-thumb" src="${item.url}" alt="" /><span class="file-meta"><strong title="${escapeHtml(item.file.name)}">${escapeHtml(item.file.name)}</strong></span><span class="muted">${formatBytes(item.file.size)}</span><span class="row-actions"><button class="icon-button up" aria-label="Move up" ${index === 0 ? "disabled" : ""}><i data-lucide="chevron-up"></i></button><button class="icon-button down" aria-label="Move down" ${index === total - 1 ? "disabled" : ""}><i data-lucide="chevron-down"></i></button><button class="icon-button del" aria-label="Remove"><i data-lucide="x"></i></button></span>`;
    row.querySelector(".up").addEventListener("click", () => moveImg(index, index - 1));
    row.querySelector(".down").addEventListener("click", () => moveImg(index, index + 1));
    row.querySelector(".del").addEventListener("click", () => {
      URL.revokeObjectURL(item.url);
      state.imgFiles = state.imgFiles.filter((e) => e.id !== item.id);
      renderImgList();
    });
    list.appendChild(row);
  });
  const totalBytes = state.imgFiles.reduce((s, i) => s + i.file.size, 0);
  $("#img-count").textContent = `${total} image${total === 1 ? "" : "s"} · ${formatBytes(totalBytes)}`;
  $("#img-run").disabled = total === 0;
  $("#img-work").classList.toggle("hidden", total === 0);
  $("[data-dropzone='img']").classList.toggle("hidden", total > 0);
  window.lucide?.createIcons();
}

function moveImg(from, to) {
  if (to < 0 || to >= state.imgFiles.length) return;
  const [moved] = state.imgFiles.splice(from, 1);
  state.imgFiles.splice(to, 0, moved);
  renderImgList();
}

function resetImg() {
  state.imgFiles.forEach((i) => URL.revokeObjectURL(i.url));
  state.imgFiles = [];
  renderImgList();
}

function getImgOutputName() {
  const input = $("#img-output-name");
  const base = sanitizeBaseName(input.value);
  input.value = base;
  return `${base}.pdf`;
}

// Decode (respecting EXIF rotation) and re-encode as PNG or JPEG for pdf-lib.
async function imageToEmbeddable(file) {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const maxSide = 4000;
  const ratio = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
  canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
  const isPng = file.type === "image/png";
  const context = canvas.getContext("2d");
  if (!isPng) { context.fillStyle = "white"; context.fillRect(0, 0, canvas.width, canvas.height); }
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, isPng ? "image/png" : "image/jpeg", 0.92));
  if (!blob) throw new Error("Image conversion failed");
  return { bytes: await blob.arrayBuffer(), isPng, width: canvas.width, height: canvas.height };
}

async function createPdfFromImages() {
  if (!state.imgFiles.length) return;
  const mode = $("input[name='img-page']:checked")?.value || "fit";
  setBusy(true, "Creating PDF…", "Reading the first image.", 5);
  try {
    const output = await PDFDocument.create();
    output.setProducer("PDF Bench");
    for (let i = 0; i < state.imgFiles.length; i++) {
      const { file } = state.imgFiles[i];
      updateBusy(`Adding ${file.name}`, 5 + (i / state.imgFiles.length) * 88);
      const data = await imageToEmbeddable(file);
      const image = data.isPng ? await output.embedPng(data.bytes) : await output.embedJpg(data.bytes);
      if (mode === "a4") {
        const landscape = data.width > data.height;
        const pw = landscape ? 841.89 : 595.28, ph = landscape ? 595.28 : 841.89, margin = 28;
        const scale = Math.min((pw - margin * 2) / data.width, (ph - margin * 2) / data.height);
        const w = data.width * scale, h = data.height * scale;
        output.addPage([pw, ph]).drawImage(image, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
      } else {
        // 1 image pixel = 0.75pt (96 dpi), capped to a sensible page size.
        const cap = Math.min(1, 1400 / Math.max(data.width * 0.75, data.height * 0.75));
        const w = data.width * 0.75 * cap, h = data.height * 0.75 * cap;
        output.addPage([w, h]).drawImage(image, { x: 0, y: 0, width: w, height: h });
      }
    }
    updateBusy("Creating your download…", 96);
    const bytes = await output.save({ useObjectStreams: true });
    downloadBytes(bytes, getImgOutputName());
    toast(`PDF downloaded (${formatBytes(bytes.byteLength)}).`);
  } catch (error) {
    console.error(error);
    toast("One of those images could not be converted.", "error");
  } finally { setBusy(false); }
}

setupDropzone("img", loadImgFiles, (list) => [...list]);
$("#img-add").addEventListener("click", () => $("#img-input").click());
$("#img-reset").addEventListener("click", resetImg);
$("#img-run").addEventListener("click", createPdfFromImages);
$("#img-output-name").addEventListener("blur", getImgOutputName);
$$(`input[name="img-page"]`).forEach((input) => input.addEventListener("change", () => {
  $$(".comp-radio", $("#img-panel")).forEach((card) => card.classList.toggle("selected", card.contains($("input[name='img-page']:checked"))));
}));
window.lucide?.createIcons();
