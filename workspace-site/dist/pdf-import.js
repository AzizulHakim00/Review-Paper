// Match only by audited checksum, or an explicit unused catalog ID.
export function matchPdf(file, entries, ids) {
  const known=entries.filter(item=>item.sha256===file.sha);
  if(known.length>1)throw Error('Ambiguous archive checksum; contact the owner.');
  if(known.length===1){
    if(known[0].bytes!==file.size||!ids.has(known[0].id))throw Error('Archive metadata mismatch.');
    return known[0].id;
  }
  const match=/^(FTD-\d{3})(?:[_. -]|$)/i.exec(file.name);
  const id=match?.[1].toUpperCase();
  if(!id||!ids.has(id))throw Error('No audited match or explicit catalog ID.');
  if(entries.some(item=>item.id===id))throw Error('Does not match the audited PDF for '+id+'.');
  return id;
}
