import { getPool } from "../client.js";

function mapTender(row) {
  return {
    id: row.id,
    reference: row.reference,
    title: row.title,
    contractingAuthority: row.contracting_authority,
    sourceFileName: row.source_file_name,
    storedFileName: row.stored_file_name,
    filePath: row.file_path,
    fileHash: row.file_hash,
    mimeType: row.mime_type,
    fileSize: Number(row.file_size),
    pageCount: row.page_count,
    status: row.status,
    errorMessage: row.error_message,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function mapPage(row) {
  return {
    id: row.id,
    tenderId: row.tender_id,
    pageNumber: row.page_number,
    extractionMethod: row.extraction_method,
    status: row.status,
    text: row.text,
    confidence: row.confidence === null ? undefined : Number(row.confidence),
    warnings: row.warnings,
    pageImagePath: row.page_image_path ?? undefined,
    imageChecksum: row.image_checksum ?? undefined,
    processorVersion: row.processor_version,
    ocrAttempts: row.ocr_attempts,
    textRegions: row.text_regions ?? [],
    createdAt: row.created_at.toISOString(),
  };
}

export async function createTender(input, pool = getPool()) {
  const result = await pool.query(
    `INSERT INTO tenders (
      id, source_file_name, stored_file_name, file_path, file_hash,
      mime_type, file_size, status
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
    RETURNING *`,
    [
      input.id,
      input.sourceFileName,
      input.storedFileName,
      input.filePath,
      input.fileHash,
      input.mimeType,
      input.fileSize,
      input.status,
    ],
  );
  return mapTender(result.rows[0]);
}

export async function findTenderByHash(fileHash, pool = getPool()) {
  const result = await pool.query("SELECT * FROM tenders WHERE file_hash = $1", [fileHash]);
  return result.rows[0] ? mapTender(result.rows[0]) : null;
}

export async function findTenderById(id, pool = getPool()) {
  const result = await pool.query("SELECT * FROM tenders WHERE id = $1", [id]);
  return result.rows[0] ? mapTender(result.rows[0]) : null;
}

export async function listTenders(pool = getPool()) {
  const result = await pool.query("SELECT * FROM tenders ORDER BY created_at DESC");
  return result.rows.map(mapTender);
}

export async function updateTenderStatus(id, status, values = {}, pool = getPool()) {
  const result = await pool.query(
    `UPDATE tenders
     SET status = $2,
         page_count = COALESCE($3, page_count),
         error_message = $4,
         updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [id, status, values.pageCount ?? null, values.errorMessage ?? null],
  );
  return result.rows[0] ? mapTender(result.rows[0]) : null;
}

export async function replaceTenderPages(tenderId, pages, pool = getPool()) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("DELETE FROM tender_pages WHERE tender_id = $1", [tenderId]);
    for (const page of pages) {
      await client.query(
        `INSERT INTO tender_pages (
          id, tender_id, page_number, extraction_method, status,
          text, confidence, warnings, page_image_path, image_checksum,
          processor_version, ocr_attempts
          , text_regions
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11, $12::jsonb, $13::jsonb)`,
        [
          page.id,
          tenderId,
          page.pageNumber,
          page.extractionMethod,
          page.status,
          page.text,
          page.confidence ?? null,
          JSON.stringify(page.warnings ?? []),
          page.pageImagePath ?? null,
          page.imageChecksum ?? null,
          page.processorVersion,
          JSON.stringify(page.ocrAttempts ?? []),
          JSON.stringify(page.textRegions ?? []),
        ],
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function correctTenderPageText(
  { id, tenderId, pageNumber, correctedText, reason },
  pool = getPool(),
) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const current = await client.query(
      "SELECT * FROM tender_pages WHERE tender_id = $1 AND page_number = $2 FOR UPDATE",
      [tenderId, pageNumber],
    );
    if (!current.rowCount) {
      await client.query("ROLLBACK");
      return null;
    }
    const page = current.rows[0];
    const warnings = [...new Set([...(page.warnings ?? []), "OCR_MANUALLY_CORRECTED"])];
    await client.query(
      `INSERT INTO tender_page_revisions (
        id, tender_page_id, tender_id, page_number, previous_text, corrected_text, reason
      ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [id, page.id, tenderId, pageNumber, page.text, correctedText, reason],
    );
    const updated = await client.query(
      `UPDATE tender_pages
       SET text = $3, warnings = $4::jsonb
       WHERE tender_id = $1 AND page_number = $2
       RETURNING *`,
      [tenderId, pageNumber, correctedText, JSON.stringify(warnings)],
    );
    await client.query("DELETE FROM qualifications WHERE tender_id = $1", [tenderId]);
    await client.query("DELETE FROM requirements WHERE tender_id = $1", [tenderId]);
    await client.query("COMMIT");
    return mapPage(updated.rows[0]);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function listTenderPages(tenderId, pool = getPool()) {
  const result = await pool.query(
    "SELECT * FROM tender_pages WHERE tender_id = $1 ORDER BY page_number",
    [tenderId],
  );
  return result.rows.map(mapPage);
}

export async function createExtractionRun(input, pool = getPool()) {
  await pool.query(
    `INSERT INTO extraction_runs (
      id, tender_id, status, processor_version, started_at
    ) VALUES ($1, $2, $3, $4, NOW())`,
    [input.id, input.tenderId, input.status, input.processorVersion],
  );
}

export async function completeExtractionRun(id, values, pool = getPool()) {
  await pool.query(
    `UPDATE extraction_runs
     SET status = $2,
         pages_total = $3,
         pages_processed = $4,
         errors = $5::jsonb,
         completed_at = NOW()
     WHERE id = $1`,
    [id, values.status, values.pagesTotal, values.pagesProcessed, JSON.stringify(values.errors ?? [])],
  );
}
