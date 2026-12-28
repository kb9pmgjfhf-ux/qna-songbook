// Settings that belong to this device only (e.g. whose iPad it is).

export const ROLES = {
  sebastian: {
    label: 'Sebastian',
    detail: 'Gitarre: Akkorde wie im Sheet (plus Transpose), Capo groß angezeigt.',
  },
  moritz: {
    label: 'Moritz',
    detail: 'Bass: klingende Akkorde. Bei Songs, in denen Moritz Gitarre spielt, wechselt die Anzeige automatisch auf Gitarre (mit eigenem Capo).',
  },
};

const ROLE_KEY = 'qna.role';

export function getRole() {
  let role = localStorage.getItem(ROLE_KEY);
  if (role === 'moritz-bass' || role === 'moritz-gitarre') {   // older app version
    role = 'moritz';
    localStorage.setItem(ROLE_KEY, role);
  }
  return role in ROLES ? role : null;
}

export function setRole(role) {
  if (!(role in ROLES)) throw new Error('Unbekannte Rolle: ' + role);
  localStorage.setItem(ROLE_KEY, role);
}

const SIZE_KEY = 'qna.sheetSize';

export function getSheetSize() {
  return Number(localStorage.getItem(SIZE_KEY)) || (innerWidth < 600 ? 13 : 17);
}

export function setSheetSize(px) {
  localStorage.setItem(SIZE_KEY, String(Math.min(36, Math.max(11, px))));
}
