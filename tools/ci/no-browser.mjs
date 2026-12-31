// The BAT still launches the real preview server. Puppeteer opens its URL.
if (process.argv[1]?.endsWith('launch.mjs')) process.argv.push('--no-browser')
