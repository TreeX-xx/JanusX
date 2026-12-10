// Locate the signed-package picker in current developer settings or in an older comparison build.
export async function developerPackageButton(page) {
  const button = page.getByRole('button', { name: /^(Import plugin package|导入插件包)$/ })
  if (await button.isVisible() && await button.isEnabled()) return button
  await page.getByRole('tab', { name: /^(Developer|开发者)$/ }).click()
  const name = /^(Enable local development mode|开启本地开发模式)$/
  const toggle = page.getByRole('checkbox', { name })
  if (!await toggle.isChecked()) await toggle.click()
  await page.getByRole('checkbox', { name, checked: true }).waitFor()
  const sourceGroup = page.locator('details:not([open]) > summary').filter({ hasText: /^(Add a local plugin|添加本地插件)$/ })
  if (await sourceGroup.count()) await sourceGroup.click()
  return button
}
