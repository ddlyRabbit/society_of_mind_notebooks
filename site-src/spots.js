// Used both when serving the page and when its count changes in an open tab.
export function availability(signups, places) {
  const left = Math.max(0, places - signups);
  return {
    home: left ? 'Connect Google Drive to sign up.' : 'All spots are taken. Existing users can still sign in.',
    invite: left ? 'Connect Google Drive to sign up.' : 'Existing users can still sign in.',
    spots: left === 0 ? `All ${places} spots are taken.` :
      left === 1 ? 'Only 1 spot remains.' : `Only ${left} spots remain.`
  };
}
