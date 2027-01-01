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

// Make the highlighted range measure at the lower part of a 1000px scrollport; centring should
// put its middle (710) at the scrollport middle (500) => scrollTop 210.
const scrollport = win.document.querySelector('[data-conversation-scroll]')
scrollport.getBoundingClientRect = () => ({ top: 0, height: 1000, bottom: 1000, left: 0, right: 500, width: 500 })
const scrollCalls = []
scrollport.scrollTo = function (options) { scrollCalls.push(options); this.scrollTop = options.top }
win.Range.prototype.getBoundingClientRect = () => ({ top: 700, height: 20, bottom: 720, left: 0, right: 100, width: 100 })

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
check('click centres the highlighted range in the scrollport',
  scrollCalls.length === 1 && Math.abs(scrollCalls[0].top - 210) < 0.01, JSON.stringify(scrollCalls[0]))
check('precise CSS highlight set', win.CSS.highlights.has('dsh-quote-click-jump-highlight'))
const hl = win.CSS.highlights.get('dsh-quote-click-jump-highlight')
const highlighted = hl && hl.ranges && hl.ranges[0] ? hl.ranges[0].toString() : ''
check('highlight range is only the quoted text', highlighted.includes('谁指它') && highlighted.includes('ASSUME CS:CODES'), JSON.stringify(highlighted.slice(0, 120)))
check('quote preview is exposed as a keyboard button',
  preview.getAttribute('role') === 'button' && preview.getAttribute('tabindex') === '0'
  && (preview.getAttribute('aria-label') || '') !== '')

win.document.dispatchEvent(new win.MouseEvent('pointerdown', { bubbles: true }))
check('pointerdown clears the previous highlight', !win.CSS.highlights.has('dsh-quote-click-jump-highlight'))

scrollCalls.length = 0
preview.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
check('Enter activates the quote jump', scrollCalls.length === 1
  && win.CSS.highlights.has('dsh-quote-click-jump-highlight'))

win.CSS.highlights.clear()
scrollCalls.length = 0
previews[1].dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }))
check('unmatched quote does not scroll', scrollCalls.length === 0)
check('unmatched quote sets no highlight', !win.CSS.highlights.has('dsh-quote-click-jump-highlight'))

check('disposer defined', typeof win.__dshQuoteClickJumpDispose === 'function')
for (const d of cleanups) { try { d() } catch {} }
check('disposer clears the DOM integration', typeof win.__dshQuoteClickJumpDispose !== 'function')

// --- cross-column quote from @xlennart/dsh-side-chat: "> 主对话选文" prefix + main-column scope ---
const sideHtml = `<!doctype html><html><body>
  <div class="dsh-sc-root" data-side-chat-layout="split">
    <section data-side-chat-main>
      <div data-chat-node-key="m1" data-chat-flow-kind="assistant-step" data-chat-turn="1">
        <div data-text-interaction-source>
          <p>RCR AX,1：带进位的循环右移。它把 AX 的最低位送进 CF，同时把原来的 CF 移到最高位。</p>
        </div>
      </div>
    </section>
    <section data-side-chat-side>
      <div data-chat-node-key="s0" data-chat-flow-kind="assistant-step" data-chat-turn="1">
        <div data-text-interaction-source>
          <p>RCR AX,1：带进位的循环右移。它把 AX 的最低位送进 CF，同时把原来的 CF 移到最高位。</p>
        </div>
      </div>
      <div data-chat-node-key="s1" data-chat-flow-kind="user" data-chat-turn="2">
        <div data-message-bubble data-text-interaction-source>
          <span data-quote-preview=""><span data-quote-preview-text="">主对话选文

RCR AX,1：带进位的循环右移。它把 AX 的最低位送进 CF，同时把原来的 CF 移到最高位。</span></span>
          <p>RCR是带循环的右移，那么 1 是什么意思</p>
        </div>
      </div>
    </section>
  </div>
</body></html>`
const dom2 = new JSDOM(sideHtml, { url: 'http://localhost/' })
const win2 = dom2.window
let def2 = null
win2.__ModuleLoader__ = { load(d) { def2 = d } }
new Function('window', src)(win2)
const mod2 = def2.factory(() => fakeReact)
win2.HTMLElement.prototype.getBoundingClientRect = function () { return rect }
win2.HTMLElement.prototype.getClientRects = function () { return [rect] }
let scrolled2 = null
win2.HTMLElement.prototype.scrollIntoView = function () { scrolled2 = this }
win2.getSelection = () => ({ isCollapsed: true, rangeCount: 0 })
win2.CSS = win2.CSS || {}
win2.CSS.highlights = new Map()
win2.Highlight = class Highlight { constructor(...ranges) { this.ranges = ranges } }
const cleanups2 = []
mod2.apply({
  effect(fn) { const dispose = fn(); cleanups2.push(dispose); return dispose },
  slots: { inject(_key, cb) { return cb() }, register() { return () => {} } },
})
const sidePreview = win2.document.querySelector('[data-quote-preview]')
sidePreview.querySelector('[data-quote-preview-text]').dispatchEvent(new win2.MouseEvent('click', { bubbles: true, cancelable: true }))
check('side-chat 主对话选文 quote jumps to the main-column message',
  scrolled2 === win2.document.querySelector('[data-side-chat-main] [data-chat-node-key="m1"]'),
  String(scrolled2?.getAttribute('data-chat-node-key')))
const sideHl = win2.CSS.highlights.get('dsh-quote-click-jump-highlight')
check('side-chat main quote highlights the main-column text',
  sideHl && sideHl.ranges[0].toString().includes('带进位的循环右移'))
for (const d of cleanups2) { try { d() } catch {} }

// --- KaTeX/selection-style quote: MathML + rendered HTML appear twice in the quoted text ---
const thetaK = '<span class="katex"><span class="katex-mathml"><math><semantics><mrow><mi>𝜃</mi><mi>𝑖</mi></mrow><annotation encoding="application/x-tex">\\theta_i</annotation></semantics></math></span><span class="katex-html" aria-hidden="true"><span>θ</span><span>i</span></span></span>'
const wpK = '<span class="katex"><span class="katex-mathml"><math><semantics><mrow><mi>𝑊</mi><mi>𝑃</mi></mrow><annotation encoding="application/x-tex">{}^W P</annotation></semantics></math></span><span class="katex-html" aria-hidden="true"><span>W</span><span>P</span></span></span>'
const mathHtml = `<!doctype html><html><body>
  <div data-conversation-scroll>
    <div data-chat-node-key="m1" data-chat-flow-kind="assistant-step" data-chat-turn="1">
      <div data-text-interaction-source>
        <p>已知 ${thetaK} → 求 ${wpK}</p>
      </div>
    </div>
    <div data-chat-node-key="m2" data-chat-flow-kind="user" data-chat-turn="2">
      <div data-message-bubble data-text-interaction-source>
        <span data-quote-preview=""><span data-quote-preview-text="">主对话选文

已知 𝜃𝑖θi → 求 𝑊𝑃WP</span></span>
      </div>
    </div>
  </div>
</body></html>`
const dom3 = new JSDOM(mathHtml, { url: 'http://localhost/' })
const win3 = dom3.window
let def3 = null
win3.__ModuleLoader__ = { load(d) { def3 = d } }
new Function('window', src)(win3)
const mod3 = def3.factory(() => fakeReact)
win3.HTMLElement.prototype.getBoundingClientRect = function () { return rect }
win3.HTMLElement.prototype.getClientRects = function () { return [rect] }
let scrolled3 = null
win3.HTMLElement.prototype.scrollIntoView = function () { scrolled3 = this }
win3.getSelection = () => ({ isCollapsed: true, rangeCount: 0 })
win3.CSS = win3.CSS || {}
win3.CSS.highlights = new Map()
win3.Highlight = class Highlight { constructor(...ranges) { this.ranges = ranges } }
const cleanups3 = []
mod3.apply({
  effect(fn) { const dispose = fn(); cleanups3.push(dispose); return dispose },
  slots: { inject(_key, cb) { return cb() }, register() { return () => {} } },
})
win3.document.querySelector('[data-quote-preview-text]').dispatchEvent(new win3.MouseEvent('click', { bubbles: true, cancelable: true }))
check('KaTeX selection quote finds the source message', scrolled3 === win3.document.querySelector('[data-chat-node-key="m1"]'))
check('KaTeX selection quote sets a precise highlight', win3.CSS.highlights.has('dsh-quote-click-jump-highlight'))
for (const d of cleanups3) { try { d() } catch {} }

console.log(`RESULT ${passed} passed, ${failed} failed`)
process.exit(failed === 0 ? 0 : 1)
