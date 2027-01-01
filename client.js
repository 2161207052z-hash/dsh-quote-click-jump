/**
 * dsh-quote-click-jump — click a blue quote preview in a sent message and jump
 * back to the source message, highlighting only the quoted text.
 *
 * The matching is done against the text currently rendered in the Chat flow:
 * the quote preview stores the Markdown source of the selection, while the
 * source message is rendered Markdown. Both sides are reduced to their
 * letters and digits before comparison, so formatting markers and whitespace
 * do not prevent a match. No Host service, network request, or storage is used.
 */
window.__ModuleLoader__.load({
  id: 'dsh-quote-click-jump',
  factory(require) {
    'use strict'

    const React = require('react')
    const PLUGIN_ID = 'dsh-quote-click-jump'
    const HIGHLIGHT_NAME = 'dsh-quote-click-jump-highlight'
    const FLASH_ATTRIBUTE = 'data-dsh-quote-click-jump-flash'
    const STYLE_ATTRIBUTE = 'data-dsh-quote-click-jump-style'
    const ENHANCED_ATTRIBUTE = 'data-dsh-quote-click-jump-enhanced'
    const TOAST_CLASS = 'dsh-quote-click-jump-toast'
    const WORD_CHAR = /[\p{L}\p{N}]/u

    const BLOCK_TAGS = new Set([
      'ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'DD', 'DETAILS', 'DIV', 'DL', 'DT',
      'FIELDSET', 'FIGCAPTION', 'FIGURE', 'FOOTER', 'FORM', 'H1', 'H2', 'H3', 'H4',
      'H5', 'H6', 'HEADER', 'HR', 'LI', 'MAIN', 'NAV', 'OL', 'P', 'PRE', 'SECTION',
      'SUMMARY', 'TABLE', 'TBODY', 'TD', 'TFOOT', 'TH', 'THEAD', 'TR', 'UL',
    ])

    const BASE_SKIP_SELECTOR = [
      'button', 'input', 'textarea', 'select', 'option', 'script', 'style', 'noscript', 'template',
      '[hidden]', '.sr-only',
      '[data-text-interaction-exclude]', '[data-turn-process-hidden]',
    ].join(', ')

    const STYLE = `
[data-chat-node-key] [data-quote-preview]:not([data-removable]) { cursor: pointer; }
@media (hover: hover) {
  [data-chat-node-key] [data-quote-preview]:not([data-removable]):hover [data-quote-preview-text] {
    text-decoration: underline;
    text-underline-offset: 2px;
  }
}
[data-chat-node-key] [data-quote-preview]:not([data-removable]):focus-visible {
  outline: 2px solid var(--dsw-alias-state-business-primary, #5b7cfa);
  outline-offset: 2px;
  border-radius: 2px;
}
::highlight(${HIGHLIGHT_NAME}) {
  background-color: rgba(91, 124, 250, 0.30);
  background-color: color-mix(in srgb, var(--dsw-alias-state-business-primary, #5b7cfa) 28%, transparent);
  color: inherit;
}
[${FLASH_ATTRIBUTE}] {
  outline: 2px solid var(--dsw-alias-state-business-primary, #5b7cfa);
  outline-offset: 4px;
  border-radius: 6px;
}
.${TOAST_CLASS} {
  position: fixed;
  left: 50%;
  bottom: 96px;
  z-index: 10080;
  transform: translateX(-50%);
  max-width: min(90vw, 460px);
  padding: 8px 14px;
  border: 1px solid var(--dsw-alias-border-l2, #3a3a4a);
  border-radius: 8px;
  background: var(--dsw-alias-bg-overlay, #24242f);
  color: var(--dsw-alias-label-primary, #e8e8ee);
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.3);
  font-size: 12px;
  line-height: 1.5;
  pointer-events: none;
}
`

    /** Reduce text to its Unicode letters and digits for formatting-insensitive comparison. */
    function flattenText(text) {
      let out = ''
      for (const ch of String(text || '').normalize('NFKC')) if (WORD_CHAR.test(ch)) out += ch
      return out
    }

    /**
     * Walk text under one message node and retain a map back to each text-node offset.
     * mathMode selects how KaTeX's two representations are treated:
     * - visible: rendered `.katex-html` only (what the reader sees);
     * - selection: `.katex-mathml` without annotation + `.katex-html` (Selection.toString());
     * - tex: the complete mathml including its TeX annotation + `.katex-html`.
     */
    function projectText(root, win, mathMode = 'visible') {
      const chars = []
      const map = []
      const push = (ch, entry) => { chars.push(ch); map.push(entry) }
      const isSkipped = (el) => {
        try { if (el.matches(BASE_SKIP_SELECTOR)) return true } catch { /* ignore invalid selector in a degraded doc */ }
        let inMathml = false
        try { inMathml = el.closest('.katex-mathml') !== null } catch { inMathml = false }
        if (inMathml) {
          if (mathMode === 'visible') return true
          if (mathMode === 'selection' && el.localName === 'annotation') return true
          return false
        }
        try {
          if (el.getAttribute('aria-hidden') === 'true' && !el.matches('.katex-html')) return true
        } catch { /* best effort */ }
        try {
          const style = win.getComputedStyle(el)
          if (style.display === 'none' || style.visibility === 'hidden') return true
        } catch { /* best effort */ }
        return false
      }
      const visit = (node) => {
        if (node.nodeType === 3) {
          const text = node.nodeValue || ''
          for (let i = 0; i < text.length; i++) push(text.charAt(i), { node, offset: i })
          return
        }
        if (node.nodeType !== 1) return
        if (node !== root && isSkipped(node)) return
        if (node.tagName === 'BR') { push('\n', null); return }
        const block = BLOCK_TAGS.has(node.tagName)
        if (block) push('\n', null)
        for (const child of node.childNodes) visit(child)
        if (block) push('\n', null)
      }
      visit(root)
      return { chars, map }
    }

    /** Flatten a projection while retaining the raw character index of every kept character. */
    function flattenProjection(projection) {
      let text = ''
      const map = []
      const raw = projection.chars.join('')
      let i = 0
      while (i < raw.length) {
        const codePoint = raw.codePointAt(i)
        const ch = String.fromCodePoint(codePoint)
        for (const normalized of ch.normalize('NFKC')) {
          if (WORD_CHAR.test(normalized)) { text += normalized; map.push(i) }
        }
        i += ch.length
      }
      return { text, map, raw }
    }

    /**
     * Build a DOM Range for the quoted text inside one candidate message.
     * KaTeX formulas appear twice in `Selection.toString()` (assistive MathML then
     * rendered HTML), so a first visible-text match can fail. Fall back to the
     * Selection-style projection that includes `.katex-mathml` without annotation.
     * @returns {Range | null}
     */
    function findQuoteRange(win, candidate, flatQuote) {
      const doc = win.document
      for (const mathMode of ['visible', 'selection', 'tex']) {
        const projection = projectText(candidate, win, mathMode)
        const flat = flattenProjection(projection)
        const at = flat.text.indexOf(flatQuote)
        if (at < 0) continue
        const startEntry = projection.map[flat.map[at]]
        const endRaw = flat.map[at + flatQuote.length - 1]
        const endEntry = projection.map[endRaw]
        if (!startEntry || !endEntry) continue
        let endLength = 1
        const endPoint = flat.raw.codePointAt(endRaw)
        if (endPoint !== undefined && endPoint > 0xffff) endLength = 2
        try {
          const range = doc.createRange()
          range.setStart(startEntry.node, startEntry.offset)
          range.setEnd(endEntry.node, endEntry.offset + endLength)
          // Range.toString() includes KaTeX's hidden annotation and differs from
          // Selection.toString(), so only the visible mode can be re-validated this way.
          if (mathMode !== 'visible' || flattenText(range.toString()) === flatQuote) return range
        } catch { /* try the next projection */ }
      }
      return null
    }

    function isInView(win, element) {
      try {
        const rect = element.getBoundingClientRect()
        const height = win.innerHeight || win.document.documentElement.clientHeight || 0
        const width = win.innerWidth || win.document.documentElement.clientWidth || 0
        return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < height
          && rect.right > 0 && rect.left < width
      } catch { return true }
    }

    // --- Tiny toast store shared with the shell.overlay slot component -------------------------
    const toastState = { text: null, timer: 0 }
    const toastListeners = new Set()
    const notifyToast = () => { for (const listener of [...toastListeners]) listener() }
    function showToast(text) {
      toastState.text = text
      if (toastState.timer) clearTimeout(toastState.timer)
      toastState.timer = setTimeout(() => {
        toastState.timer = 0
        toastState.text = null
        notifyToast()
      }, 2600)
      notifyToast()
    }
    function ToastLayer() {
      const [, setRevision] = React.useState(0)
      React.useEffect(() => {
        const listener = () => setRevision((n) => n + 1)
        toastListeners.add(listener)
        return () => { toastListeners.delete(listener) }
      }, [])
      if (toastState.text === null) return null
      return React.createElement('div', { className: TOAST_CLASS, role: 'status' }, toastState.text)
    }

    /**
     * Install the browser integration for one Window.
     * Idempotent; returns a disposer that removes every listener and DOM effect.
     */
    function install(win) {
      if (!win || !win.document) return () => {}
      const doc = win.document
      if (typeof win.__dshQuoteClickJumpDispose === 'function') return win.__dshQuoteClickJumpDispose

      let disposed = false
      let clearTimer = 0
      let activeElement = null
      let settleTimers = []
      let settleCleanup = null
      let enhanceTimer = 0
      let observer = null

      const uiText = (zh, en) => /^zh/i.test(String((win.navigator && win.navigator.language) || ''))
        ? zh
        : en

      const style = doc.createElement('style')
      style.setAttribute('data-plugin', PLUGIN_ID)
      style.setAttribute('data-plugin-css', PLUGIN_ID + '/style')
      style.setAttribute(STYLE_ATTRIBUTE, '')
      style.textContent = STYLE
      ;(doc.head || doc.documentElement).appendChild(style)

      const cancelSettle = () => {
        for (const timer of settleTimers) clearTimeout(timer)
        settleTimers = []
        if (settleCleanup) { settleCleanup(); settleCleanup = null }
      }

      const clearMark = () => {
        if (clearTimer) { clearTimeout(clearTimer); clearTimer = 0 }
        try { if (win.CSS && win.CSS.highlights) win.CSS.highlights.delete(HIGHLIGHT_NAME) } catch { /* best effort */ }
        if (activeElement) activeElement.removeAttribute(FLASH_ATTRIBUTE)
        activeElement = null
      }

      const armMarkTimer = () => {
        if (clearTimer) clearTimeout(clearTimer)
        clearTimer = setTimeout(() => { clearTimer = 0; clearMark() }, 8000)
      }

      const applyMark = (element, range) => {
        clearMark()
        let precise = false
        if (range !== null && win.CSS && win.CSS.highlights && typeof win.Highlight === 'function') {
          try {
            win.CSS.highlights.set(HIGHLIGHT_NAME, new win.Highlight(range))
            precise = true
          } catch { precise = false }
        }
        if (!precise) element.setAttribute(FLASH_ATTRIBUTE, '')
        activeElement = element
        armMarkTimer()
        return precise
      }

      /** Scroll the visible scrollport so the centre of the quoted range is at its centre. */
      const centerRange = (element, range, behavior, tolerance = 0) => {
        if (range === null) return false
        let rect = null
        try { if (typeof range.getBoundingClientRect === 'function') rect = range.getBoundingClientRect() } catch { rect = null }
        if (rect === null || (rect.height <= 0 && rect.width <= 0)) return false
        let scroller = null
        try { scroller = element.closest('[data-conversation-scroll]') } catch { scroller = null }
        if (scroller === null) return false
        let host = null
        try { host = scroller.getBoundingClientRect() } catch { host = null }
        if (host === null || host.height <= 0) return false
        const rangeCenter = rect.top + rect.height / 2
        const viewCenter = host.top + host.height / 2
        const offset = rangeCenter - viewCenter
        if (Math.abs(offset) <= tolerance) return true
        const top = scroller.scrollTop + offset
        try {
          if (typeof scroller.scrollTo === 'function') scroller.scrollTo({ top, behavior })
          else scroller.scrollTop = top
        } catch { scroller.scrollTop = top }
        return true
      }

      const scheduleSettle = (element, range) => {
        cancelSettle()
        const intents = ['wheel', 'touchstart', 'pointerdown', 'keydown']
        const cancelOnInput = () => cancelSettle()
        for (const type of intents) doc.addEventListener(type, cancelOnInput, true)
        settleCleanup = () => {
          for (const type of intents) doc.removeEventListener(type, cancelOnInput, true)
        }
        for (const delay of [150, 400, 800, 1300, 1900, 2600]) {
          settleTimers.push(setTimeout(() => {
            if (disposed) return
            if (centerRange(element, range, 'auto', 2)) return
            if (isInView(win, element)) return
            try {
              element.scrollIntoView({ block: 'center', behavior: 'auto' })
            } catch { /* best effort */ }
          }, delay))
        }
        settleTimers.push(setTimeout(cancelSettle, 3000))
      }

      const scrollToElement = (element, range) => {
        let reduce = false
        try {
          reduce = typeof win.matchMedia === 'function'
            && win.matchMedia('(prefers-reduced-motion: reduce)').matches
        } catch { reduce = false }
        // Tell DSH's scroll policy this is a reader intent so the tail-follow does not snap back.
        try {
          const scroller = element.closest('[data-conversation-scroll]')
          if (scroller && typeof win.WheelEvent === 'function') {
            scroller.dispatchEvent(new win.WheelEvent('wheel', { deltaY: 0, bubbles: true, cancelable: true }))
          }
        } catch { /* best effort */ }
        if (!centerRange(element, range, 'auto')) {
          try {
            element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: reduce ? 'auto' : 'smooth' })
          } catch {
            try { element.scrollIntoView() } catch { /* ignore */ }
          }
        }
        scheduleSettle(element, range)
      }

      /** Candidate message nodes, in document order. */
      const allMessageNodes = () => Array.from(doc.querySelectorAll('[data-chat-node-key]'))

      const candidateMatches = (element, flatQuote) => {
        try {
          if (element.getClientRects().length === 0) return false
          if (typeof element.innerText === 'string' && flattenText(element.innerText).includes(flatQuote)) return true
          const plain = element.textContent || ''
          if (flattenText(plain).includes(flatQuote)) return true
          // Math-heavy messages: fall back to the same projections used for range lookup.
          for (const mathMode of ['selection', 'tex']) {
            if (flattenProjection(projectText(element, win, mathMode)).text.includes(flatQuote)) return true
          }
          return false
        } catch { return false }
      }

      /** Search the nearest preceding message first, then later messages as a fallback. */
      const findSource = (clickedMessage, flatQuote, fromMain) => {
        // The side-chat plugin puts the main and side conversations in two columns of the same
        // document. Stay inside the clicked conversation; a 主对话选文 quote targets the main column.
        const clickedSide = clickedMessage.closest('[data-side-chat-side]')
        const clickedMain = clickedMessage.closest('[data-side-chat-main]')
        const mainRoot = doc.querySelector('[data-side-chat-main]')
        let scope = null
        if (clickedSide) scope = fromMain ? mainRoot : clickedSide
        else if (clickedMain) scope = clickedMain
        else if (fromMain) scope = mainRoot ?? doc
        const all = scope ? Array.from(scope.querySelectorAll('[data-chat-node-key]')) : allMessageNodes()
        const clickedIndex = all.indexOf(clickedMessage)
        if (clickedIndex >= 0) {
          for (let i = clickedIndex - 1; i >= 0; i--) {
            if (candidateMatches(all[i], flatQuote)) return all[i]
          }
          for (let i = clickedIndex + 1; i < all.length; i++) {
            if (candidateMatches(all[i], flatQuote)) return all[i]
          }
        } else {
          for (const element of all) {
            if (element !== clickedMessage && candidateMatches(element, flatQuote)) return element
          }
        }
        return null
      }

      /** Make one sent quote preview keyboard reachable and give it a hover hint. */
      const enhancePreview = (preview) => {
        if (preview.hasAttribute(ENHANCED_ATTRIBUTE)) return
        if (preview.hasAttribute('data-removable')) return
        if (preview.closest('[data-composer-quote], [data-composer-card]')) return
        preview.setAttribute(ENHANCED_ATTRIBUTE, '')
        preview.setAttribute('role', 'button')
        preview.setAttribute('tabindex', '0')
        const label = uiText('点击跳回引用的原文', 'Click to jump to the quoted source')
        preview.setAttribute('aria-label', label)
        preview.setAttribute('title', label)
      }
      const enhanceAll = () => {
        for (const preview of doc.querySelectorAll('[data-chat-node-key] [data-quote-preview]')) enhancePreview(preview)
      }
      const scheduleEnhance = () => {
        if (disposed || enhanceTimer) return
        enhanceTimer = setTimeout(() => { enhanceTimer = 0; enhanceAll() }, 80)
      }

      const onClick = (event) => {
        if (disposed) return
        if (typeof event.button === 'number' && event.button !== 0) return
        const target = event.target
        if (!target || typeof target.closest !== 'function') return
        const preview = target.closest('[data-quote-preview]')
        if (!preview) return
        // Composer quotes are editable and have their own removal control; only sent quote previews are ours.
        if (preview.hasAttribute('data-removable')) return
        if (preview.closest('[data-composer-quote], [data-composer-card]')) return
        const clickedMessage = preview.closest('[data-chat-node-key]')
        if (!clickedMessage) return
        const textEl = preview.querySelector('[data-quote-preview-text]')
        const quote = textEl ? (textEl.textContent || '') : ''
        let flatQuote = flattenText(quote)
        if (!flatQuote) return
        // @xlennart/dsh-side-chat serializes a main-conversation quote as "> 主对话选文\n>\n> text".
        // The label is not part of the quoted source, so drop it before matching.
        let fromMain = false
        if (flatQuote.startsWith('主对话选文')) {
          fromMain = true
          flatQuote = flatQuote.slice('主对话选文'.length)
          if (!flatQuote) return
        }
        // Do not hijack a drag selection that ends in the quote.
        try {
          const selection = win.getSelection()
          if (selection && !selection.isCollapsed && selection.rangeCount > 0) return
        } catch { /* ignore */ }

        event.preventDefault()
        event.stopPropagation()

        const source = findSource(clickedMessage, flatQuote, fromMain)
        if (!source) {
          showToast(uiText('未找到这段引用的原文（可能被折叠或尚未加载）。', 'Could not find the quoted text. It may be collapsed or not loaded yet.'))
          return
        }
        const range = findQuoteRange(win, source, flatQuote)
        scrollToElement(source, range)
        const precise = applyMark(source, range)
        if (!precise) showToast(uiText('已定位到原文消息，但没能精确高亮被引用的文字。', 'Located the source message, but could not precisely highlight the quoted text.'))
      }

      const onKeyDown = (event) => {
        if (disposed) return
        if (event.key !== 'Enter' && event.key !== ' ') return
        const target = event.target
        if (!target || typeof target.closest !== 'function') return
        const preview = target.closest('[data-quote-preview]')
        if (!preview || !preview.hasAttribute(ENHANCED_ATTRIBUTE)) return
        event.preventDefault()
        event.stopPropagation()
        preview.click()
      }

      // A new reader gesture clears the previous highlight; the next click sets a new one.
      const onAnyInput = (event) => {
        if (!activeElement) return
        if (event && event.type === 'keydown' && event.target && typeof event.target.closest === 'function'
          && event.target.closest('[data-quote-preview]')) return
        clearMark()
      }
      const inputTypes = ['pointerdown', 'wheel', 'touchstart', 'keydown']

      doc.addEventListener('click', onClick, true)
      doc.addEventListener('keydown', onKeyDown, true)
      for (const type of inputTypes) doc.addEventListener(type, onAnyInput, true)

      if (typeof win.MutationObserver === 'function') {
        observer = new win.MutationObserver(scheduleEnhance)
        try { observer.observe(doc.body || doc.documentElement, { childList: true, subtree: true }) } catch { observer = null }
      }
      enhanceAll()

      const dispose = () => {
        if (disposed) return
        disposed = true
        doc.removeEventListener('click', onClick, true)
        doc.removeEventListener('keydown', onKeyDown, true)
        for (const type of inputTypes) doc.removeEventListener(type, onAnyInput, true)
        if (enhanceTimer) { clearTimeout(enhanceTimer); enhanceTimer = 0 }
        if (observer) { try { observer.disconnect() } catch { /* already gone */ } }
        cancelSettle()
        clearMark()
        if (toastState.timer) { clearTimeout(toastState.timer); toastState.timer = 0; toastState.text = null; notifyToast() }
        style.remove()
        if (win.__dshQuoteClickJumpDispose === dispose) delete win.__dshQuoteClickJumpDispose
      }
      win.__dshQuoteClickJumpDispose = dispose
      return dispose
    }

    const name = 'quote-click-jump'
    const inject = ['slots']

    function apply(ctx) {
      if (typeof window === 'undefined') return
      ctx.effect(() => install(window), 'quote-click-jump: document integration')
      ctx.slots.inject('shell.overlay', () => ctx.slots.register({
        name: 'shell.overlay', id: 'dsh-quote-click-jump-toast', order: 1000,
      }, ToastLayer))
    }

    return { name, inject, apply }
  },
})
