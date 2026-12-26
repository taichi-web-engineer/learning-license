// scripts/ の CLI が共有する引数の解釈と使い方の表示。
// options は util.parseArgs の options に、表示用の valueName と description を足したもの
import { parseArgs } from 'node:util';

/** strict に解釈する。不明な引数、値の欠けた・空の引数、空の位置引数、同じ引数の重複（multiple の引数を除く）では例外を投げる */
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
    // 空の変数を渡した `"$SRC"` を、カレントディレクトリなどとして先に進めない
    if (kind === 'positional' && value === '') {
      throw new Error('Positional argument is empty');
    }
    if (kind !== 'option') continue;
    // util.parseArgs は後の指定で上書きするので、検査されない先の値を残さないよう重複を拒む
    if (seen.has(name) && !options[name].multiple) {
      throw new Error(`Option '--${name}' is given twice`);
    }
    seen.add(name);
    // 空の変数を渡した `--ref "$REF"` などを、指定なしとして先に進めない
    if (value === '') throw new Error(`Option '--${name}' has an empty value`);
  }
  return parsed;
}

/** 必須の引数の値を返す。指定がなければ例外を投げる */
export function requireOption(values, name) {
  if (values[name] === undefined) {
    throw new Error(`Option '--${name}' is required`);
  }
  return values[name];
}

/** 0 以上の整数の文字列を数にする。範囲外や数でない値では例外を投げる */
export function toInteger(name, value, { min, max = Number.MAX_SAFE_INTEGER }) {
  const n = /^\d+$/.test(value) ? Number(value) : Number.NaN;
  if (!(n >= min && n <= max)) {
    const range =
      max === Number.MAX_SAFE_INTEGER ? `>= ${min}` : `from ${min} to ${max}`;
    throw new Error(`Option '--${name}' must be an integer ${range}`);
  }
  return n;
}

/**
 * コマンドラインの引数を parse で解釈し、その結果を返す。parse が例外を投げたらエラーと使い方を出して 1 で、
 * 結果の help が真なら使い方を出して 0 で終える。ファイルや API に触れる前に呼ぶ。
 * help のときは、使い方の種類を選べるよう usage に結果を渡す
 */
export function parseOrExit(parse, usage) {
  let opts;
  try {
    opts = parse(process.argv.slice(2));
  } catch (err) {
    console.error(`Error: ${err.message}\n\n${usage()}`);
    process.exit(1);
  }
  if (opts.help) {
    console.log(usage(opts));
    process.exit(0);
  }
  return opts;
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
