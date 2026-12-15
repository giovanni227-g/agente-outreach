// Link wa.me e testo per i canali manuali.
export function numeroWa(tel) {
  let t = String(tel).replace(/\D/g, '');
  if (t.startsWith('0039')) t = t.slice(4);
  if (t.startsWith('39') && t.length > 10) t = t.slice(2);
  return `39${t}`;
}
export const linkWa = (tel, testo) => `https://wa.me/${numeroWa(tel)}?text=${encodeURIComponent(testo)}`;

export const ISTRUZIONI_CANALE = {
  whatsapp: 'Salva l\'immagine, tocca il pulsante, allega l\'immagine, invia.',
  whatsapp_fisso: 'Numero fisso: funziona solo se usano WhatsApp Business. Se non lo trova, prova Instagram.',
  instagram: 'Copia il testo, apri Instagram, mandalo in DM con l\'immagine.',
};

// Il link Instagram arriva dalla scheda Google, che chiunque può modificare: accetto solo (www.)instagram.com, sempre in https.
export function instagramSicuro(url) {
  try {
    const u = new URL(String(url || '').trim());
    if (!['http:', 'https:'].includes(u.protocol) || !['instagram.com', 'www.instagram.com'].includes(u.hostname)) return '';
    u.protocol = 'https:';
    return u.href;
  } catch { return ''; }
}
