const path = require('path')
const { merge } = require('webpack-merge')
const commonConfiguration = require('./webpack.common.js')
const portFinderSync = require('portfinder-sync')
const siteHeaders = require('../site.json').headers
const workerHeaders = require('../scripts/worker-headers.js')

// the production headers, plus the dev server's own socket
const devSecurityHeaders = Object.fromEntries(
    siteHeaders
        .find((rule) => rule.source === '/(.*)')
        .headers.map(({ key, value }) => [
            key,
            key === 'Content-Security-Policy'
                ? value
                      .replace("connect-src 'self'", "connect-src 'self' ws://127.0.0.1:8080 ws://localhost:8080")
                      .replace('; upgrade-insecure-requests', '')
                : value,
        ])
)

module.exports = merge(commonConfiguration, {
    stats: 'errors-warnings',
    mode: 'development',
    devtool: 'source-map',
    infrastructureLogging: {
        level: 'warn',
    },
    devServer: {
        host: '127.0.0.1',
        port: portFinderSync.getPort(8080),
        open: true,
        server: 'http',
        allowedHosts: ['127.0.0.1', 'localhost'],
        headers: (req) => {
            const pathname = new URL(req.url, 'http://localhost').pathname
            return {
                ...devSecurityHeaders,
                ...workerHeaders(pathname),
            }
        },
        hot: false,
        watchFiles: ['src/**', 'static/**'],
        static: {
            watch: true,
            directory: path.join(__dirname, '../static'),
        },
        client: {
            logging: 'none',
            overlay: true,
            progress: false,
        },
    },
})
