#!/usr/bin/env node
// web/pnpm-workspace.yaml の allowBuilds・trustPolicyExclude・overrides に、どの依存にも当たらない項目が残っていないことを検査する。
// pnpm は当たらない項目を黙って無視するため、依存の更新で不要になった項目が気付かれないまま残り、後から入った別の依存に意図せず当たり得る。
//
// - allowBuilds・trustPolicyExclude: 項目（名前か「名前@版」。版は || で並べられる）に当たる版が pnpm-lock.yaml にあること
// - overrides: selector（「親>対象」。親と対象は「名前@範囲」で、範囲は省ける）が依存の宣言のどれかに当たること。
//   pnpm と同じく、対象の宣言の範囲が selector の範囲と重なり、宣言した依存の版が親の範囲を満たすときに当たるとする
//
// 依存の宣言は web/package.json と、node_modules/.pnpm に置かれた依存の package.json から読むため、pnpm install の後に実行する
// （mise.toml の tasks.lint は deps に依存する）。検査できない形の項目は飛ばさずに違反とする。
// 引数で web/ の代わりに検査するディレクトリを渡せる（テスト用）。違反があれば終了コード 1、検査自体の失敗は 2 で終わる。
import { glob, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { ROOT, WEB_DIR } from './paths.mjs';

// scripts/ は package.json を持たないため、依存は web/ の devDependencies から読む
const requireFromWeb = createRequire(path.join(WEB_DIR, 'package.json'));
const semver = requireFromWeb('semver');
const { parse } = requireFromWeb('yaml');

const DEPENDENCY_FIELDS = [
  'dependencies',
  'optionalDependencies',
  'peerDependencies',
];

// 「名前@範囲」を名前と範囲に分ける。pnpm と同じく、先頭（scope の @）の後の最初の @ で分け、範囲がなければ undefined
const splitSpecifier = (specifier) => {
  const separator = specifier.indexOf('@', 1);
  return separator === -1
    ? { name: specifier, range: undefined }
    : {
        name: specifier.slice(0, separator),
        range: specifier.slice(separator + 1),
      };
};
// 末尾が @ の形（範囲が空）は、pnpm では範囲なしと扱いが違うため検査できない形とする
const isRange = (range) =>
  range === undefined || (range !== '' && semver.validRange(range) !== null);

// overrides の selector を親と対象に分ける。pnpm と同じく、空白・|・@ の直後でない > を区切りにする（>= などの範囲の > と分ける）。
// 親を 2 段以上たどる形と、範囲として読めない形は検査できないため undefined
const parseSelector = (selector) => {
  const parts = selector.split(/(?<=[^ |@])>/);
  const target = splitSpecifier(parts.at(-1));
  const parent = parts.length === 2 ? splitSpecifier(parts[0]) : undefined;
  return parts.length <= 2 && isRange(target.range) && isRange(parent?.range)
    ? { parent, target }
    : undefined;
};

// 依存の宣言を持つ package.json と、宣言を読む欄。devDependencies はプロジェクトのものだけを読む。
// node_modules/.pnpm の項目ごとに置かれた依存の package.json（scope のある名前は scope のディレクトリの下）を読む。
// 依存の依存はリンクで置かれ、glob はリンクの先を探さない。pnpm は lockfile から外れた版の項目もしばらく残すため、
// pnpm-lock.yaml にある「名前@版」のものだけを使う
async function readManifests(directory, lockedKeys) {
  const readJson = async (file) =>
    JSON.parse(await readFile(path.join(directory, file), 'utf8'));
  const files = await Array.fromAsync(
    glob('node_modules/.pnpm/*/node_modules/{*,@*/*}/package.json', {
      cwd: directory,
    }),
  );
  const installed = await Promise.all(files.map(readJson));
  return [
    {
      manifest: await readJson('package.json'),
      fields: [...DEPENDENCY_FIELDS, 'devDependencies'],
    },
    ...installed
      .filter(({ name, version }) => lockedKeys.has(`${name}@${version}`))
      .map((manifest) => ({ manifest, fields: DEPENDENCY_FIELDS })),
  ];
}

// 範囲 a と b が重なるか。semver.intersects はプレリリースの固定版（0.8.0-beta.0）と ^0.8.0-beta.0 を重ならないと
// 判定し、semver.satisfies は * がプレリリースの固定版を含まないと判定するため、どちらかで重なれば重なるとする
const rangesOverlap = (a, b) =>
  semver.intersects(a, b) ||
  (semver.valid(a) !== null && semver.satisfies(a, b)) ||
  (semver.valid(b) !== null && semver.satisfies(b, a));
// 範囲として読めない宣言（npm: や git の URL）は、selector に範囲がないときだけ当たる
const specMatches = (range, spec) =>
  !range || (semver.validRange(spec) !== null && rangesOverlap(spec, range));
// 「名前@範囲」の specifier に、名前と版を持つ pkg（依存の package.json や lockfile の項目）が当たるか
const matchesSpecifier = ({ name, range }, pkg) =>
  pkg.name === name && (!range || semver.satisfies(pkg.version, range));
const parentMatches = (parent, manifest) =>
  parent === undefined || matchesSpecifier(parent, manifest);
const isDeclared = (manifests, { parent, target }) =>
  manifests.some(
    ({ manifest, fields }) =>
      parentMatches(parent, manifest) &&
      fields.some((field) => {
        const spec = manifest[field]?.[target.name];
        return spec !== undefined && specMatches(target.range, spec);
      }),
  );

// allowBuilds・trustPolicyExclude の項目 entries のうち、pnpm-lock.yaml の項目 locked に当たらないものの違反。
// 版単位で許可・除外する運用のため、|| で並べた版はそれぞれが lockfile にあることを求める
function packageViolations(setting, entries, locked) {
  return entries.flatMap((entry) => {
    const { name, range } = splitSpecifier(entry);
    if (!isRange(range)) {
      return [`${setting} の「${entry}」が検査できない形`];
    }
    const alternatives = range?.split('||').map((part) => part.trim()) ?? [
      undefined,
    ];
    return alternatives
      .filter(
        (alternative) =>
          !locked.some((pkg) =>
            matchesSpecifier({ name, range: alternative }, pkg),
          ),
      )
      .map(
        (alternative) =>
          `${setting} の「${entry}」${alternatives.length > 1 ? `の「${alternative}」` : ''}に当たる版が pnpm-lock.yaml にない`,
      );
  });
}

async function overrideViolations(directory, selectors, lockedKeys) {
  if (selectors.length === 0) {
    return [];
  }
  const manifests = await readManifests(directory, lockedKeys);
  return selectors.flatMap((selector) => {
    const parsed = parseSelector(selector);
    if (parsed === undefined) {
      return [`overrides の「${selector}」が検査できない形`];
    }
    return isDeclared(manifests, parsed)
      ? []
      : [`overrides の「${selector}」が、どの依存の宣言にも当たらない`];
  });
}

// overrides の selector と値の組。pnpm は、selector を rules に置き unused などの設定と並べるグループの形も受け付ける
const overrideRules = (overrides) =>
  typeof overrides?.rules === 'object' ? overrides.rules : (overrides ?? {});

async function lint(directory) {
  const readYaml = async (file) =>
    parse(await readFile(path.join(directory, file), 'utf8')) ?? {};
  const workspace = await readYaml('pnpm-workspace.yaml');
  const lockedKeys = new Set(
    Object.keys((await readYaml('pnpm-lock.yaml')).packages ?? {}),
  );
  const locked = [...lockedKeys].map((key) => {
    const { name, range } = splitSpecifier(key);
    return { name, version: range };
  });
  return [
    ...packageViolations(
      'allowBuilds',
      Object.keys(workspace.allowBuilds ?? {}),
      locked,
    ),
    ...packageViolations(
      'trustPolicyExclude',
      workspace.trustPolicyExclude ?? [],
      locked,
    ),
    ...(await overrideViolations(
      directory,
      Object.keys(overrideRules(workspace.overrides)),
      lockedKeys,
    )),
  ];
}

try {
  const directory = path.resolve(ROOT, process.argv[2] ?? WEB_DIR);
  const violations = await lint(directory);
  if (violations.length > 0) {
    console.error(
      `${path.relative(ROOT, path.join(directory, 'pnpm-workspace.yaml'))} に、どの依存にも当たらない項目があります（不要になった項目は消してください）:`,
    );
    for (const violation of violations) {
      console.error(`- ${violation}`);
    }
    process.exitCode = 1;
  }
} catch (error) {
  console.error(error);
  process.exitCode = 2;
}
