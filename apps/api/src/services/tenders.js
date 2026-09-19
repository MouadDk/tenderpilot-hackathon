import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, open, rename, stat, unlink } from "node:fs/promises";
import { basename, isAbsolute, relative, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { randomUUID } from "node:crypto";
import { TenderUploadSchema } from "@tenderpilot/contracts";
import {
  createTender,
  findTenderByHash,
  findTenderById,
  listTenderPages,
  listTenders,
  updateTenderStatus,
} from "@tenderpilot/database";
import { calculateFileSha256 } from "@tenderpilot/document-processing";

export const MAX_UPLOAD_MB = 50;

function httpError(statusCode, message) {
  return Object.assign(new Error(message), { statusCode });
}

async function hasPdfSignature(filePath) {
  const handle = await open(filePath, "r");
  try {
    const signature = Buffer.alloc(5);
    await handle.read(signature, 0, signature.length, 0);
    return signature.toString("ascii") === "%PDF-";
  } finally {
    await handle.close();
  }
}

function toUploadContract(tender) {
  return TenderUploadSchema.parse({
    id: tender.id,
    sourceFileName: tender.sourceFileName,
    storedFileName: tender.storedFileName,
    filePath: tender.filePath,
    fileHash: tender.fileHash,
    fileSize: tender.fileSize,
    mimeType: tender.mimeType,
    status: tender.status,
    pageCount: tender.pageCount,
    createdAt: tender.createdAt,
  });
}

function resolveWorkspacePath(workspaceRoot, storedPath) {
  const absolutePath = resolve(workspaceRoot, storedPath);
  const pathFromWorkspace = relative(workspaceRoot, absolutePath);
  if (pathFromWorkspace.startsWith("..") || isAbsolute(pathFromWorkspace)) {
    throw new Error("Stored file path is outside the workspace");
  }
  return absolutePath;
}

export function createTenderService({ pool, queue, workspaceRoot, uploadDirectory }) {
  const absoluteUploadDirectory = resolve(workspaceRoot, uploadDirectory);

  return {
    async upload(part) {
      if (!part) throw httpError(400, "Aucun fichier reçu : choisissez un avis d'appel d'offres au format PDF.");
      if (part.mimetype !== "application/pdf") {
        part.file.resume();
        throw httpError(415, "Seuls les fichiers PDF sont acceptés.");
      }

      await mkdir(absoluteUploadDirectory, { recursive: true });
      const id = randomUUID();
      const temporaryPath = resolve(absoluteUploadDirectory, `${id}.uploading`);
      const storedFileName = `${id}.pdf`;
      const absoluteFilePath = resolve(absoluteUploadDirectory, storedFileName);
      let persisted = false;

      try {
        await pipeline(part.file, createWriteStream(temporaryPath, { flags: "wx" }));
        // The multipart parser cuts an oversized file instead of failing: never keep a truncated PDF.
        if (part.file.truncated) {
          throw httpError(413, `Le fichier dépasse la taille maximale de ${MAX_UPLOAD_MB} Mo. Compressez le PDF ou retirez les annexes inutiles.`);
        }
        const fileStats = await stat(temporaryPath);
        if (!fileStats.size) throw httpError(400, "Le fichier PDF est vide.");
        if (!(await hasPdfSignature(temporaryPath))) {
          throw httpError(415, "Ce fichier n'est pas un vrai PDF (il a peut-être seulement été renommé en .pdf). Exportez le document au format PDF.");
        }

        const fileHash = await calculateFileSha256(temporaryPath);
        const existing = await findTenderByHash(fileHash, pool);
        if (existing) {
          await unlink(temporaryPath);
          if (["failed", "needs_review"].includes(existing.status)) {
            const previousJob = await queue.getJob(existing.id);
            if (previousJob) await previousJob.remove();
            await queue.add(
              "extract-tender",
              { tenderId: existing.id },
              { jobId: existing.id, attempts: 2, backoff: { type: "exponential", delay: 1000 } },
            );
            const retried = await updateTenderStatus(existing.id, "queued", {}, pool);
            return { tender: toUploadContract(retried), duplicate: true, retried: true };
          }
          return { tender: existing, duplicate: true, retried: false };
        }

        await rename(temporaryPath, absoluteFilePath);
        const storedPath = relative(workspaceRoot, absoluteFilePath).replaceAll("\\", "/");
        let tender = await createTender(
          {
            id,
            sourceFileName: basename(part.filename || "tender.pdf"),
            storedFileName,
            filePath: storedPath,
            fileHash,
            fileSize: fileStats.size,
            mimeType: "application/pdf",
            status: "uploaded",
          },
          pool,
        );
        persisted = true;

        try {
          await queue.add(
            "extract-tender",
            { tenderId: id },
            { jobId: id, attempts: 2, backoff: { type: "exponential", delay: 1000 } },
          );
        } catch (error) {
          await updateTenderStatus(id, "failed", { errorMessage: "Could not queue extraction" }, pool);
          throw httpError(503, `Could not queue extraction: ${error.message}`);
        }
        tender = await updateTenderStatus(id, "queued", {}, pool);
        return { tender: toUploadContract(tender), duplicate: false };
      } catch (error) {
        await unlink(temporaryPath).catch(() => {});
        if (!persisted) await unlink(absoluteFilePath).catch(() => {});
        throw error;
      }
    },

    list() {
      return listTenders(pool);
    },

    find(id) {
      return findTenderById(id, pool);
    },

    pages(id) {
      return listTenderPages(id, pool);
    },

    async openFile(id) {
      const tender = await findTenderById(id, pool);
      if (!tender) return null;
      return {
        tender,
        stream: createReadStream(resolveWorkspacePath(workspaceRoot, tender.filePath)),
      };
    },

    async openPageImage(id, pageNumber) {
      const tender = await findTenderById(id, pool);
      if (!tender) return null;
      const pages = await listTenderPages(id, pool);
      const page = pages.find((p) => p.pageNumber === Number(pageNumber));
      if (!page || !page.pageImagePath) return null;
      let absolutePath;
      try {
        absolutePath = resolveWorkspacePath(workspaceRoot, page.pageImagePath);
      } catch {
        return null;
      }
      try {
        await stat(absolutePath);
        return {
          stream: createReadStream(absolutePath),
          contentType: "image/png",
        };
      } catch {
        return null;
      }
    },
  };
}
