const maxPdfSize = 25 * 1024 * 1024;
const pdfKey = id => "papers/" + id + ".pdf";
const pdfId = /^(FTD-\d{3}|REF-\d{2}|PROJECT-\d{2})$/;
const pdfMagic = new TextDecoder();

async function paperIds(bucket) {
  if (!bucket) throw new HttpError(503, "Paper storage is unavailable.");
  const ids=[];
  let cursor;
  do {
    const page=await bucket.list({prefix:"papers/", limit:1000,cursor});
    for(const item of page.objects){
      const id = item.key.slice(7,-4);
      if(pdfId.test(id) && item.key===pdfKey(id)) ids.push(id);
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while(cursor);
  return ids.sort();
}

async function savePaper(request, bucket, id, expected) {
  if (!bucket) throw new HttpError(503, "Paper storage is unavailable.");
  const key=pdfKey(id);
  const exists=await bucket.head(key);
  if(exists){
    if(expected && exists.size===expected.bytes && exists.customMetadata?.sha256===expected.sha256) return {id,alreadyStored:true};
    throw new HttpError(409, "A PDF is already stored for this record.");
  }
  const bytes = await readBytes(request, expected?.bytes ?? maxPdfSize);
  if (bytes.length < 12 || !pdfMagic.decode(bytes.subarray(0, 8)).startsWith("%PDF-")) throw new HttpError(415,"Select a PDF file.");
  const sha = [...new Uint8Array(await crypto.subtle.digest("SHA-256",bytes))].map(byte=>byte.toString(16).padStart(2,"0")).join("");
  if (expected && (bytes.length !== expected.bytes || sha !== expected.sha256)) throw new HttpError(422, "This file does not match the audited archive.");
  const stored=await bucket.put(key,bytes,{
    httpMetadata:{contentType:"application/pdf"},
    customMetadata:{sha256:sha},
    onlyIf:{etagDoesNotMatch:"*"},
  });
  if(stored===null) {
    const latest=await bucket.head(key);
    if(expected && latest?.customMetadata?.sha256===expected.sha256) return {id,alreadyStored:true};
    throw new HttpError(409,"A PDF is already stored for this record.");
  }
  return {id,bytes:bytes.length};
}

function requestedRange(header, size) {
  if(!header) return undefined;
  const match=/^bytes=(\d*)-(\d*)$/.exec(header);
  if(!match||(!match[1]&&!match[2])) return null;
  if(!match[1]){
    const suffix=Number(match[2]);
    return Number.isSafeInteger(suffix)&&suffix>0 ? {offset:Math.max(0,size-suffix),length:Math.min(size,suffix)} : null;
  }
  const offset=Number(match[1]);
  const end=match[2]?Math.min(Number(match[2]),size-1):size-1;
  return Number.isSafeInteger(offset)&&Number.isSafeInteger(end)&&offset<=end ? {offset,length:end-offset+1}:null;
}

async function readPaper(request,bucket,id) {
  if(!bucket) throw new HttpError(503,"Paper storage is unavailable.");
  const key=pdfKey(id);
  const stored=await bucket.head(key);
  if(!stored) throw new HttpError(404,"This record has no PDF stored in the workspace.");
  const headers=responseHeaders({
    "Content-Type":"application/pdf","Content-Disposition":'inline; filename="'+id+'.pdf"',
    "Accept-Ranges":"bytes","Cache-Control":"private, no-store",
    "Cross-Origin-Resource-Policy":"same-origin",
    "Content-Security-Policy":"frame-ancestors 'self'",
  });
  const range=requestedRange(request.headers.get("range"),stored.size);
  if(range===null)return new Response(null,{status:416,headers:{...headers,"Content-Range":"bytes */"+stored.size}});
  const pdf=request.method==="HEAD"?null:await bucket.get(key,range?{range}:undefined);
  if(request.method!=="HEAD"&&!pdf)throw new HttpError(404,"This PDF has not been stored.");
  headers["Content-Length"]=String(range?.length??stored.size);
  if(range)headers["Content-Range"]="bytes "+range.offset+"-"+(range.offset+range.length-1)+"/"+stored.size;
  return new Response(pdf?.body??null,{status:range?206:200,headers});
}
