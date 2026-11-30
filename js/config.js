// Google sign-in settings. The client ID comes from the "Pelican Portal" Google Cloud project
// (Google Auth Platform > Clients). It is public by design; there is no secret in the app.
// The Packer version: an Apps Script web app owned by a Packer account, so it counts as Packer's own
// app and needs no admin review. Students open this link and sign in with their Packer Google account.
export const SCRIPT_URL = 'https://script.google.com/a/macros/packer.edu/s/AKfycbzjPCeCbq4T852h4lWni3Tf_VVwxssLvCZeeepftq8H3pLwjN2Wn9DAiQTuD4WY04el/exec';

export const GOOGLE_CLIENT_ID = '369239719481-rt4fk7rqk0lrl4ordrc624qk6jm6rk1n.apps.googleusercontent.com';

// What the app asks Google for. All read-only except: its own hidden data file in Drive,
// and the "Pelican Portal" calendar it creates for planned work.
export const SCOPES = [
  'openid', 'email',
  'https://www.googleapis.com/auth/classroom.courses.readonly',
  'https://www.googleapis.com/auth/classroom.coursework.me.readonly',
  'https://www.googleapis.com/auth/classroom.courseworkmaterials.readonly',
  'https://www.googleapis.com/auth/classroom.announcements.readonly',
  'https://www.googleapis.com/auth/calendar.readonly',
  'https://www.googleapis.com/auth/calendar.app.created',
  'https://www.googleapis.com/auth/documents.readonly',
  'https://www.googleapis.com/auth/drive.appdata',
];
