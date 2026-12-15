// Local-only PDF text inspection. No document content is passed to a network service.
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
const bytes = new Uint8Array(fs.readFileSync(process.argv[2]))
if(bytes.byteLength > 20 * 1024 * 1024) process.exit(2)
const root=fileURLToPath(new URL('../node_modules/pdfjs-dist/',import.meta.url))
try {
  const document = await getDocument({
    data:bytes, isEvalSupported:false, disableFontFace:true, useSystemFonts:false,
    cMapUrl:root+'cmaps/', cMapPacked:true, standardFontDataUrl:root+'standard_fonts/', verbosity:0,
  }).promise
  const pages=[]
  let total=0
  for(let n=1;n<=Math.min(document.numPages,50)&&total<500000;n++){
    const page=await document.getPage(n)
    const content=await page.getTextContent()
    let text='',previousY=null
    for(const item of content.items){
      if(typeof item.str!=='string') continue
      const y=item.transform[5]
      if(previousY!==null&&Math.abs(y-previousY)>2) text+='\n'
      text+=item.str+(item.hasEOL?'\n':' ')
      previousY=y
    }
    const trimmed=text.trim().slice(0,500000-total)
    total+=trimmed.length
    pages.push([n,trimmed]);page.cleanup()
  }
  await document.destroy()
  process.stdout.write(JSON.stringify(pages))
} catch { process.exitCode=2 }
