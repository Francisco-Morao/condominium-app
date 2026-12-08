const { app } = require('electron');
const path = require('path');

const USER_DATA_DIR = app.getPath('userData');
const DATA_DIR = path.join(app.getAppPath(), 'data');
const DOCUMENTS_DIR = path.join(DATA_DIR, 'documents');

module.exports = {
  AUTH_LOG_FILE: path.join(USER_DATA_DIR, 'auth-debug.log'),
  DATA_DIR,
  DOCUMENTS_DIR,
  POLLS_FILE: path.join(USER_DATA_DIR, 'polls.json'),
  SESSION_FILE: path.join(USER_DATA_DIR, 'session.json')
};
