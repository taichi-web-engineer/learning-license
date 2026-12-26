// data/ 配下の JSON 1 ファイルあたりの文字数上限。
// 上限値の SSoT は .agents/retrospective.json の detectors.large-output.chars（AI が 1 回で読める出力の上限）
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './paths.mjs';

const RETROSPECTIVE_CONFIG_PATH = path.join(
  ROOT,
  '.agents',
  'retrospective.json',
);

function loadMaxFileChars() {
  const config = JSON.parse(fs.readFileSync(RETROSPECTIVE_CONFIG_PATH, 'utf8'));
  const limit = config?.detectors?.['large-output']?.chars;
  if (!Number.isInteger(limit) || limit <= 0) {
    throw new Error(
      `Invalid detectors.large-output.chars in ${RETROSPECTIVE_CONFIG_PATH}: expected positive integer`,
    );
  }
  return limit;
}

export const MAX_FILE_CHARS = loadMaxFileChars();

/**
 * ファイルの中身が上限を超えていれば、その説明を errors に積む（文字数は Unicode のコードポイントで数える）
 * @param {string} raw
 * @param {string} label
 * @param {string[]} errors
 */
export function checkFileChars(raw, label, errors) {
  const charCount = [...raw].length;
  if (charCount > MAX_FILE_CHARS) {
    errors.push(
      `${label}: exceeds ${MAX_FILE_CHARS} characters (${charCount} chars)`,
    );
  }
}
