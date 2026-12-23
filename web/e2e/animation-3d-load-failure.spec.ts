import { expect, test } from '@playwright/test';
import { revealAnimationAnswer } from './animation-cards';

test('3D 図解のスクリプトを読み込めないとき、案内文を出し、説明文はタブで切り替わる', async ({
  page,
}) => {
  let blocked = 0;
  await page.route('**/fukusenzuScene-*.js', (route) => {
    blocked += 1;
    return route.abort();
  });

  const { diagramBlock } = await revealAnimationAnswer(
    page,
    'fukusenzu-steps-3d',
  );

  await expect(
    diagramBlock.getByText('この端末では 3D 図解を表示できません'),
  ).toBeVisible();
  // チャンク名が変わって遮断が空振りしたまま、別の理由の失敗で通ることを防ぐ
  expect(blocked).toBeGreaterThan(0);

  // 代表カード rs-009 は Step 1 から始まる
  await expect(diagramBlock.getByText('① 電源の白')).toBeVisible();
  for (const [tab, caption] of [
    ['Step 2', '② 電源の黒'],
    ['Step 3', '③ スイッチから照明へ'],
    ['電気の流れ', '粒は電流の通り道'],
    ['Step 1', '① 電源の白'],
  ] as const) {
    await diagramBlock.getByRole('button', { name: tab }).click();
    await expect(diagramBlock.getByText(caption)).toBeVisible();
  }
});
