const { app, BrowserWindow } = require('electron');
const path = require('path');
const catalogoController = require('./controllers/catalogoController');
const indice = require('./services/indiceService');

function createWindow () {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 600,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  win.loadFile(path.join(__dirname, 'views', 'index.html'));
  win.setMenuBarVisibility(false);
}

app.whenReady().then(() => {
  indice.abrir(catalogoController.caminhoDoBanco());
  catalogoController.registrar();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('will-quit', () => {
  catalogoController.cancelarIndexacao();
  indice.fechar();
});
