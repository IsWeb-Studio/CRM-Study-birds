// The website owns taxonomy. Quotes carry its labels with each selected offer;
// a quote can intentionally contain more than one main field or specialty.
export function quoteStudyDetails(item) {
  return [
    ['Study field', String(item?.fieldOfStudy || '').trim()],
  ].filter(([,value])=>value);
}

export function quoteStudyDetailsHtml(item, escapeHtml) {
  return quoteStudyDetails(item).map(([label,value])=>
    `<div class="info-line"><strong>${label}:</strong> <span dir="auto">${escapeHtml(value)}</span></div>`
  ).join('');
}
