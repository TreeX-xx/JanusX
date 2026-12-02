import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  boundedConversationPrompt,
  referenceToken,
  type ConversationReference,
} from '../../src/shared/conversation-context'

/** Exercise the native CLI transport with an actual readable image and its inline element description. */
export async function pickedButtonPrompt(directory: string, instruction: string) {
  const screenshotPath = join(directory, 'element.png')
  const image = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j5c0AAAAASUVORK5CYII='
  const path = join(directory, 'element.json')
  const selector = 'section#pro > button'
  const quote = JSON.stringify({ selector, text: 'Buy', screenshot: screenshotPath })
  await writeFile(screenshotPath, Buffer.from(image, 'base64'))
  await writeFile(path, quote)
  const ref: ConversationReference = {
    id: 'picked-button',
    name: 'button · Buy',
    kind: 'element',
    path,
    screenshotPath,
    quote,
    inline: true,
  }
  return {
    text: boundedConversationPrompt(instruction + ' ' + referenceToken(ref), [ref]),
    image,
    screenshotPath,
    selector,
  }
}
