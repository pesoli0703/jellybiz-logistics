import React from 'react'
import { site } from '../../lib/site'

/**
 * Minimal, safe renderer for assistant replies. Supports paragraphs, "- " / "1. "
 * lists, **bold**, URLs, emails and the business phone number. Everything is
 * built as React nodes — no HTML is ever injected.
 */

const TOKEN_RE =
  /(\*\*[^*\n]+\*\*|https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"]|[\w.+-]+@[\w-]+\.[\w.-]+|\+?\d[\d\s-]{8,}\d)/g

const businessDigits = site.phoneIntl.replace(/\D/g, '') // 2347084243119

function isBusinessPhone(text: string) {
  const digits = text.replace(/\D/g, '')
  return digits === businessDigits || `234${digits.replace(/^0/, '')}` === businessDigits
}

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = []
  let last = 0
  let i = 0
  for (const match of text.matchAll(TOKEN_RE)) {
    const token = match[0]
    const start = match.index ?? 0
    if (start > last) nodes.push(text.slice(last, start))
    const key = `${keyPrefix}-${i++}`

    if (token.startsWith('**')) {
      nodes.push(
        <strong key={key} className="font-semibold">
          {token.slice(2, -2)}
        </strong>
      )
    } else if (/^https?:\/\//.test(token)) {
      nodes.push(
        <a key={key} href={token} target="_blank" rel="noreferrer noopener" className="break-all font-medium underline underline-offset-2">
          {token.replace(/^https?:\/\//, '')}
        </a>
      )
    } else if (token.includes('@')) {
      nodes.push(
        <a key={key} href={`mailto:${token}`} className="break-all font-medium underline underline-offset-2">
          {token}
        </a>
      )
    } else if (isBusinessPhone(token)) {
      nodes.push(
        <a key={key} href={`tel:${site.phoneIntl}`} className="font-medium underline underline-offset-2">
          {token}
        </a>
      )
    } else {
      nodes.push(token)
    }
    last = start + token.length
  }
  if (last < text.length) nodes.push(text.slice(last))
  return nodes
}

type Block = { type: 'p'; text: string } | { type: 'ul' | 'ol'; items: string[] }

function toBlocks(content: string): Block[] {
  const blocks: Block[] = []
  const lines = content.replace(/\r\n/g, '\n').split('\n')
  let paragraph: string[] = []

  const flush = () => {
    if (paragraph.length) {
      blocks.push({ type: 'p', text: paragraph.join('\n') })
      paragraph = []
    }
  }

  for (const rawLine of lines) {
    const line = rawLine.trimEnd()
    const ul = line.match(/^\s*(?:[-*•]|\u2022)\s+(.*)$/)
    const ol = line.match(/^\s*\d+[.)]\s+(.*)$/)
    if (ul || ol) {
      flush()
      const type = ul ? 'ul' : 'ol'
      const item = (ul ? ul[1] : ol![1]).trim()
      const lastBlock = blocks[blocks.length - 1]
      if (lastBlock && lastBlock.type === type) lastBlock.items.push(item)
      else blocks.push({ type, items: [item] })
    } else if (!line.trim()) {
      flush()
    } else {
      paragraph.push(line.replace(/^#{1,6}\s+/, ''))
    }
  }
  flush()
  return blocks
}

export default function RichText({ content }: { content: string }) {
  const blocks = toBlocks(content)
  return (
    <>
      {blocks.map((block, bi) => {
        if (block.type === 'p') {
          const lines = block.text.split('\n')
          return (
            <p key={bi} className={bi > 0 ? 'mt-2' : undefined}>
              {lines.map((line, li) => (
                <React.Fragment key={li}>
                  {li > 0 && <br />}
                  {renderInline(line, `${bi}-${li}`)}
                </React.Fragment>
              ))}
            </p>
          )
        }
        const List = block.type === 'ul' ? 'ul' : 'ol'
        return (
          <List
            key={bi}
            className={`${bi > 0 ? 'mt-2 ' : ''}${block.type === 'ul' ? 'list-disc' : 'list-decimal'} space-y-1 pl-5`}
          >
            {block.items.map((item, ii) => (
              <li key={ii}>{renderInline(item, `${bi}-${ii}`)}</li>
            ))}
          </List>
        )
      })}
    </>
  )
}
