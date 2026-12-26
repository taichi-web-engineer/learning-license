import { expect, type Locator, test } from '@playwright/test';
import { navigateToTab, openApp } from './helpers';

async function clickTimes(button: Locator, times: number): Promise<void> {
  for (let i = 0; i < times; i++) {
    await button.click();
  }
}

test('早見表の圧着シミュレーターで 1.6mm×7本・2.0mm×5本の大スリーブと範囲外の文言を判定できる', async ({
  page,
}) => {
  await openApp(page);
  await navigateToTab(page, 1);

  const simulator = page.locator('div.instrument-inset', {
    hasText: '圧着シミュレーター（1.6mm・2.0mm単線）',
  });
  await expect(simulator).toBeVisible();

  const inc16 = simulator.getByRole('button', { name: '1.6mmを増やす' });
  const dec16 = simulator.getByRole('button', { name: '1.6mmを減らす' });
  const inc20 = simulator.getByRole('button', { name: '2.0mmを増やす' });
  const count16Text = inc16.locator('..').locator('span');
  const count20Text = inc20.locator('..').locator('span');
  const sleeveText = simulator
    .getByText('スリーブ', { exact: true })
    .locator('xpath=following-sibling::div[1]');
  const markText = simulator
    .getByText('刻印', { exact: true })
    .locator('xpath=following-sibling::div[1]');
  const noteText = simulator.locator('p');

  // 初期状態（1.6mm=2, 2.0mm=0）から 1.6mm を 7 本まで増やす（上限超えも 7 本で止まる）
  await clickTimes(inc16, 6);
  await expect(count16Text).toHaveText('7');
  await expect(count20Text).toHaveText('0');
  await expect(sleeveText).toHaveText('大');
  await expect(markText).toHaveText('大');
  await expect(noteText).toHaveText(
    '合計 7 点（換算 14.0mm²：JIS付表4の大組合せ・換算法の例外 → 大・大）。',
  );

  // 1.6mm を 0 本に戻し、2.0mm を 5 本まで増やす（上限超えも 5 本で止まる）
  await clickTimes(dec16, 7);
  await clickTimes(inc20, 6);
  await expect(count16Text).toHaveText('0');
  await expect(count20Text).toHaveText('5');
  await expect(sleeveText).toHaveText('大');
  await expect(markText).toHaveText('大');
  await expect(noteText).toHaveText(
    '合計 10 点（換算 17.5mm²：JIS付表4の大組合せ → 大・大）。',
  );

  // 2.0mm×5本 + 1.6mm×1本 は JIS C 2806 の E形リングスリーブの適用組合せ外
  await inc16.click();
  await expect(count16Text).toHaveText('1');
  await expect(count20Text).toHaveText('5');
  await expect(sleeveText).toHaveText('範囲外');
  await expect(markText).toHaveText('—');
  await expect(noteText).toHaveText(
    '合計 11 点（換算 19.5mm²：JIS付表4 範囲外）。JIS C 2806 の E形リングスリーブの適用組合せ外です。',
  );
});
