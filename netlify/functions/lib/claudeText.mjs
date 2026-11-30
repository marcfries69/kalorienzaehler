// Liest die Textantwort der Messages API nach Blocktyp statt nach Position: neuere Modelle
// können vor dem Text einen (leeren) thinking- oder fallback-Block liefern. Eine Ablehnung
// (stop_reason "refusal") wird als verständlicher Fehler gemeldet statt als leere Antwort.
export const claudeText = (data) => {
  if (data?.stop_reason === 'refusal') {
    const category = data.stop_details?.category;
    throw new Error(`KI hat die Anfrage abgelehnt${category ? ` (${category})` : ''}.`);
  }
  return (data?.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
};
