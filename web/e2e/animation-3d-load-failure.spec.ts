import { expect, test } from '@playwright/test';
import { CANVAS_ANIMATION_IDS, openAnimationQuestion } from './animation-cards';

for (const animationId of CANVAS_ANIMATION_IDS) {
  test(`3D 図解 ${animationId} のスクリプトを読み込めないとき、どのタブでも、案内文とそのタブの説明文が出る`, async ({
    page,
  }) => {
    const { context, diagramBlock } = await openAnimationQuestion(
      page,
      animationId,
    );
    // 出題まで進んだ後に読み込むスクリプトは、3D 図解のものだけ
    let blocked = 0;
    await page.route('**/*.js', (route) => {
      blocked += 1;
      return route.abort();
    });
    await page.keyboard.press('Space');

    const notice = diagramBlock.getByText(
      'この端末では 3D 図解を表示できません',
    );
    await expect(notice).toBeVisible();
    // 遮断が空振りしたまま、別の理由の失敗で通ることを防ぐ
    expect(blocked).toBeGreaterThan(0);

    const caption = diagramBlock.locator(':scope > div > p');
    const captions = new Map<string, string>();
    for (const tab of await diagramBlock.getByRole('button').all()) {
      const label = await tab.innerText();
      await tab.click();
      await expect(notice, `${context}/${label}`).toBeVisible();
      await expect(caption, `${context}/${label}`).toHaveText(/\S/);
      captions.set(label, await caption.innerText());
    }
    expect(captions.size).toBeGreaterThan(1);
    expect(
      new Set(captions.values()).size,
      `${context}: ほかのタブの説明文のまま替わらないタブがある`,
    ).toBe(captions.size);
  });
}
