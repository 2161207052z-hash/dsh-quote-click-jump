import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { JSDOM } from 'jsdom'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const src = fs.readFileSync(path.join(root, 'client.js'), 'utf8')

const html = `<!doctype html><html><body>
  <div data-conversation-scroll>
    <div data-chat-node-key="k1" data-chat-flow-kind="assistant-step" data-chat-turn="1">
      <div data-text-interaction-source>
        <p><strong>谁指它</strong>：<code>ASSUME CS:CODES, DS:DATA</code> 告诉汇编器——<strong>CS 用 CODES 段，DS 用 DATA 段</strong>。</p>
      </div>
    </div>
    <div data-chat-node-key="k2" data-chat-flow-kind="user" data-chat-turn="2">
      <div data-message-bubble data-text-interaction-source>
        <span data-quote-preview=""><span data-quote-preview-text="">- **谁指它**：\`ASSUME CS:CODES, DS:DATA\` 告诉汇编器——**CS 用 CODES 段，DS 用 DATA 段**。</span></span>
        <p>大概懂了就是说前面就类似定义了两个结构体后面在通过ASSUME统一赋值是吗</p>
      </div>
    </div>
    <div data-chat-node-key="k3" data-chat-flow-kind="user" data-chat-turn="3">
      <div data-message-bubble data-text-interaction-source>
        <span data-quote-preview=""><span data-quote-preview-text="">这段话在任何消息里都找不到</span></span>
      </div>
    </div>
  </div>
</body></html>`

const dom = new JSDOM(html, { url: 'http://localhost/' })
const win = dom.window

let def = null
win.__ModuleLoader__ = { load(d) { def = d } }
new Function('window', src)(win)

const fakeReact = { useState: () => [0, () => {}], useEffect: () => {}, createElement: () => null }
const mod = def.factory(() => fakeReact)

// Minimal DOM stubs for jsdom.
const rect = { width: 100, height: 20, top: 0, left: 0, right: 100, bottom: 20 }
win.HTMLElement.prototype.getBoundingClientRect = function () { return rect }
win.HTMLElement.prototype.getClientRects = function () { return [rect] }
let scrolled = null
win.HTMLElement.prototype.scrollIntoView = function () { scrolled = this }
win.getSelection = () => ({ isCollapsed: true, rangeCount: 0 })
win.CSS = win.CSS || {}
win.CSS.highlights = new Map()
win.Highlight = class Highlight { constructor(...ranges) { this.ranges = ranges } }

const cleanups = []
const ctx = {
  effect(fn) { const dispose = fn(); cleanups.push(dispose); return dispose },
  slots: { inject(_key, cb) { return cb() }, register() { return () => {} } },
}
mod.apply(ctx)

const previews = [...win.document.querySelectorAll('[data-quote-preview]')]
let passed = 0
let failed = 0
function check(name, ok, extra = '') { if (ok) { passed++; console.log('PASS', name) } else { failed++; console.log('FAIL', name, extra) } }

const preview = previews[0]
preview.querySelector('[data-quote-preview-text]').dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }))
check('click scrolls the source message', scrolled === win.document.querySelector('[data-chat-node-key="k1"]'), String(scrolled?.getAttribute('data-chat-node-key')))
check('precise CSS highlight set', win.CSS.highlights.has('dsh-quote-click-jump-highlight'))
const hl = win.CSS.highlights.get('dsh-quote-click-jump-highlight')
const highlighted = hl && hl.ranges && hl.ranges[0] ? hl.ranges[0].toString() : ''
check('highlight range is only the quoted text', highlighted.includes('谁指它') && highlighted.includes('ASSUME CS:CODES'), JSON.stringify(highlighted.slice(0, 120)))
check('quote preview is exposed as a keyboard button',
  preview.getAttribute('role') === 'button' && preview.getAttribute('tabindex') === '0'
  && (preview.getAttribute('aria-label') || '') !== '')

win.document.dispatchEvent(new win.MouseEvent('pointerdown', { bubbles: true }))
check('pointerdown clears the previous highlight', !win.CSS.highlights.has('dsh-quote-click-jump-highlight'))

scrolled = null
preview.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
check('Enter activates the quote jump', scrolled === win.document.querySelector('[data-chat-node-key="k1"]')
  && win.CSS.highlights.has('dsh-quote-click-jump-highlight'))

win.CSS.highlights.clear()
scrolled = null
previews[1].dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }))
check('unmatched quote does not scroll', scrolled === null)
check('unmatched quote sets no highlight', !win.CSS.highlights.has('dsh-quote-click-jump-highlight'))

check('disposer defined', typeof win.__dshQuoteClickJumpDispose === 'function')
for (const d of cleanups) { try { d() } catch {} }
check('disposer clears the DOM integration', typeof win.__dshQuoteClickJumpDispose !== 'function')

console.log(`RESULT ${passed} passed, ${failed} failed`)
process.exit(failed === 0 ? 0 : 1)
