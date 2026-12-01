const { app } = require('electron')

if (process.platform === 'darwin') app.setActivationPolicy('prohibited')

app.on('browser-window-created', (_, window) => {
  window.webContents.setBackgroundThrottling(false)
  // Keep native show/hide state intact for lifecycle checks and renderer screenshots.
  window.setOpacity(0)
  window.setIgnoreMouseEvents(true)
  window.setFocusable(false)
  window.setSkipTaskbar(true)
  window.show = window.showInactive.bind(window)
  window.focus = () => {}
})
