import { expect } from '@playwright/test';

// These helpers operate the visible controls. Hidden IDs are read only to verify selection.
export async function chooseDeliveryMethod(page, method) {
  const radio = page.locator(
    'input[type="radio"][name="deliveryMethod"][value=' + JSON.stringify(method) + ']',
  );
  await radio.locator('..').click();
  await expect(radio).toBeChecked();
  const document = page.locator('[name=documentNumber]');
  if (await document.count()) await document.fill('12345678');
}
export async function chooseDeliveryDistrict(page, district) {
  const input = page.getByRole('combobox', { name: 'Distrito de entrega', exact: true });
  await input.fill(district);
  const option = page
    .locator('.pf-district-options [role=option]')
    .filter({ hasText: district })
    .first();
  await expect(option).toBeVisible();
  await option.click();
  await expect(page.locator('[name=district]')).toHaveValue(district);
}
export const agencySearch = (page) =>
  page.getByRole('combobox', { name: 'Busca tu ciudad o agencia', exact: true });
export async function openAgencyFilters(page) {
  const details = page.locator('.rn-agency-advanced');
  if ((await details.getAttribute('open')) === null) await details.locator('summary').click();
}
export async function chooseAgency(page, id) {
  if ((await page.locator('[name=agencyId]').inputValue()) === id) return;
  const change = page.getByRole('button', { name: 'Cambiar agencia', exact: true });
  if (await change.count()) await change.click();
  await agencySearch(page).click();
  const option = page.locator('[role="option"][data-agency-id=' + JSON.stringify(id) + ']');
  await expect(option).toBeVisible();
  await option.click();
  await expect(page.locator('[name=agencyId]')).toHaveValue(id);
  await expect(page.locator('.rn-agency-selected')).toBeVisible();
}
export const agencyOption = (page, id) =>
  page.locator('[role="option"][data-agency-id=' + JSON.stringify(id) + ']');
