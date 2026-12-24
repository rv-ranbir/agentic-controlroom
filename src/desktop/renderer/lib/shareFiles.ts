import type { ClipboardEvent, DragEvent } from "react";

/** Save pasted or dropped files into the project; returns their paths. */
export async function saveFiles(projectId: string, files: File[]): Promise<string[]> {
  const paths: string[] = [];
  for (const file of files) {
    if (file.size > 25 * 1024 * 1024) throw new Error(`"${file.name}" is larger than 25 MB.`);
    paths.push(await api.saveAttachment(projectId, file.name || "pasted-file", new Uint8Array(await file.arrayBuffer())));
  }
  return paths;
}

/** Paste and drop handlers for a message box. Ordinary text paste is left alone. */
export function fileInputHandlers(onFiles: (files: File[]) => void) {
  return {
    onPaste: (e: ClipboardEvent) => {
      const files = [...e.clipboardData.files];
      if (!files.length || e.clipboardData.getData("text/plain")) return;
      e.preventDefault(); onFiles(files);
    },
    onDragOver: (e: DragEvent) => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); },
    onDrop: (e: DragEvent) => {
      if (!e.dataTransfer.files.length) return;
      e.preventDefault(); onFiles([...e.dataTransfer.files]);
    },
  };
}

/** Message text plus the file list its receiver can open. */
export async function withFiles(projectId: string, agentId: string | null, text: string, paths: string[]): Promise<string> {
  if (!paths.length) return text;
  return `${text}\n\n${await api.shareAttachments(projectId, agentId ?? undefined, paths)}`;
}
