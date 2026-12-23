import fs from 'fs';
import path from 'path';

export const PROCTORING_ROOT_DIR = path.resolve(process.cwd(), 'data', 'proctoring');
export const RECORDINGS_DIR = path.resolve(PROCTORING_ROOT_DIR, 'recordings');

export function deleteRecordingFiles(filenames: string[]): { deletedFiles: number; freedBytes: number } {
  let deletedFiles = 0;
  let freedBytes = 0;

  for (const filename of filenames) {
    if (!/^[a-zA-Z0-9_-]+\.webm$/.test(filename)) continue;
    const fullPath = path.resolve(RECORDINGS_DIR, filename);
    if (!fullPath.startsWith(RECORDINGS_DIR + path.sep) || !fs.existsSync(fullPath)) continue;
    try {
      freedBytes += fs.statSync(fullPath).size;
      fs.unlinkSync(fullPath);
      deletedFiles++;
    } catch {
      // Ignore individual file errors
    }
  }

  return { deletedFiles, freedBytes };
}

function countDirectoryFilesAndBytes(dirPath: string): { files: number; bytes: number } {
  let files = 0;
  let bytes = 0;
  if (!fs.existsSync(dirPath)) return { files, bytes };

  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const childPath = path.resolve(dirPath, entry.name);
    if (!childPath.startsWith(dirPath + path.sep)) continue;
    if (entry.isDirectory()) {
      const sub = countDirectoryFilesAndBytes(childPath);
      files += sub.files;
      bytes += sub.bytes;
    } else if (entry.isFile()) {
      files++;
      bytes += fs.statSync(childPath).size;
    }
  }
  return { files, bytes };
}

/**
 * Deletes all server-side `.webm` screen/webcam recordings and `.jpg` snapshot evidence folders
 * belonging to a specific assessment ID.
 */
export function purgeAssignmentProctoringDiskFiles(
  assignmentId: string,
  extraSessionIds: string[] = []
): { deletedFiles: number; freedBytes: number } {
  const cleanId = assignmentId.trim();
  if (!cleanId) return { deletedFiles: 0, freedBytes: 0 };

  let deletedFiles = 0;
  let freedBytes = 0;

  const safeAssignmentId = cleanId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safePrefix = `proc_${safeAssignmentId}_`;
  const rawPrefix = `proc_${cleanId}_`;
  const matchedSessions = new Set(
    extraSessionIds.map((sid) => sid.replace(/[^a-zA-Z0-9_-]/g, ''))
  );

  // 1. Delete matching .webm recordings in data/proctoring/recordings/
  if (fs.existsSync(RECORDINGS_DIR)) {
    const recordingTargets = fs.readdirSync(RECORDINGS_DIR).filter((file) => {
      const match = file.match(/^(.+)_(webcam|screen)\.webm$/);
      if (!match) return false;
      const sessionId = match[1];
      return (
        matchedSessions.has(sessionId) ||
        sessionId.startsWith(safePrefix) ||
        sessionId.startsWith(rawPrefix)
      );
    });
    const res = deleteRecordingFiles(recordingTargets);
    deletedFiles += res.deletedFiles;
    freedBytes += res.freedBytes;
  }

  // 2. Delete JPEG snapshot evidence directory data/proctoring/<safeAssignmentId>/
  if (safeAssignmentId && safeAssignmentId !== 'recordings') {
    const evidenceDir = path.resolve(PROCTORING_ROOT_DIR, safeAssignmentId);
    if (evidenceDir.startsWith(PROCTORING_ROOT_DIR + path.sep) && fs.existsSync(evidenceDir)) {
      try {
        const stats = countDirectoryFilesAndBytes(evidenceDir);
        fs.rmSync(evidenceDir, { recursive: true, force: true });
        deletedFiles += stats.files;
        freedBytes += stats.bytes;
      } catch {
        // Ignore evidence directory cleanup errors
      }
    }
  }

  return { deletedFiles, freedBytes };
}
