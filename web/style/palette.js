// One place for every colour the venue uses (the folio-2025 idea: a small fixed palette instead of
// one-off colours scattered through the code). Overlay colours that carry meaning (lift & coast blue,
// braking red, ghost grey-blue) are NOT here: they stay in view3d.js and are never restyled.
export const PAL = {
  // sky / light: a sunny late-afternoon at a European circuit
  sun: '#fff1d6', hemiSky: '#cfe4ff', hemiGround: '#6b6a4a', fog: '#cfdbe4',
  // ground
  trackTint: '#ffffff', paddockTint: '#c4c6ca', grass: '#5d8a3a', grassDry: '#8a9a4a', grassTip: '#a9c463', grassBase: '#2f4a1e',
  // track furniture
  line: '#f4f4f0', kerbRed: '#d8231b', kerbWhite: '#f2f2ee', rubber: '#000000',
  coneBlue: '#1f5fff', coneYellow: '#ffd21f', coneOrange: '#ff7a00', coneBand: '#f6f6f6',
  // venue
  steel: '#c9ced6', steelDark: '#5f6670', concrete: '#b9b6ae', seatBlue: '#1d4fa8', seatRed: '#c0392b',
  tentWhite: '#f1f1ee', fence: '#8d949c', towerBody: '#22262e',
  teams: ['#e10600', '#00a19c', '#ff8000', '#1e41ff', '#00d2be', '#ffd200', '#9b0000', '#2b2d42'],
  trunk: '#6b4a2b', leaf: ['#2f6b2c', '#3d7a33', '#4b8a3a', '#2a5e2a'],
};
