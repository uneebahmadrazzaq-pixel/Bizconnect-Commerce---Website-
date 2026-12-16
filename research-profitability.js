window.researchProfitability = function (value) {
  const quantity = Number(value('quantity'));
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 999999999) return null;

  const amounts = {};
  for (const key of ['selling', 'cost', 'shipping', 'domestic', 'fulfilment', 'ebay', 'finance', 'tax', 'misc']) {
    const raw = String(value(key) ?? '').trim();
    if (!raw && ['selling', 'cost'].includes(key)) return null;
    const amount = Number(raw);
    if (!Number.isFinite(amount) || amount < 0 || amount > (key === 'tax' ? 100 : 999999999)) return null;
    amounts[key] = Math.round(amount * 100);
  }

  const { selling: sale, cost: productCost, shipping, domestic, fulfilment, ebay, finance, misc } = amounts;
  const fees = shipping + domestic + fulfilment + ebay + finance;
  const gross = sale - productCost - fees;
  const tax = Math.round(Math.max(gross, 0) * amounts.tax / 10000);
  if (!Number.isSafeInteger((sale + productCost + fees + tax + misc) * quantity)) return null;
  const net = gross - tax - misc;
  const investment = (productCost + shipping + finance) * quantity;
  const profit = net * quantity;
  return { sale, productCost, shipping, domestic, fulfilment, ebay, finance, misc, gross, tax, net, investment, profit,
    roi: investment > 0 ? profit / investment : null };
};
