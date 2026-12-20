// scripts/ の CLI が共有する引数の解釈と使い方の表示。
// options は util.parseArgs の options に、表示用の valueName と description を足したもの
import { parseArgs } from 'node:util';

/** strict に解釈する。不明な引数、値の欠けた・空の引数、同じ引数の重複では例外を投げる */
export function parseStrictArgs(
  argv,
  options,
  { allowPositionals = false } = {},
) {
  const parsed = parseArgs({
    args: argv,
    options,
    allowPositionals,
    tokens: true,
  });
  const seen = new Set();
  for (const { kind, name, value } of parsed.tokens) {
    if (kind !== 'option') continue;
    // util.parseArgs は後の指定で上書きするので、検査されない先の値を残さないよう重複を拒む
    if (seen.has(name)) throw new Error(`Option '--${name}' is given twice`);
    seen.add(name);
    // 空の変数を渡した `--ref "$REF"` などを、指定なしとして先に進めない
    if (value === '') throw new Error(`Option '--${name}' has an empty value`);
  }
  return parsed;
}

/** --help に載せる Options の各行を組み立てる */
export function formatOptions(options) {
  return Object.entries(options).map(([name, o]) => {
    const flag = [
      o.short && `-${o.short},`,
      `--${name}`,
      o.valueName && `<${o.valueName}>`,
    ]
      .filter(Boolean)
      .join(' ');
    const def =
      o.type === 'string' && o.default ? `（既定: ${o.default}）` : '';
    return `  ${flag.padEnd(28)}${o.description}${def}`;
  });
}
