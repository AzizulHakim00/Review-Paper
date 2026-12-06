const workshopKinds = new Set(["search","figure","outline"]);

function workshopView(row){
  return {id:row.id,kind:row.kind,title:row.title,body:JSON.parse(row.body),author:row.author,updatedAt:row.updated_at,version:row.version};
}

function cleanSearch(body){
  const result = {
    database:stringValue(body.database,80,"Database",true).trim(),
    date:stringValue(body.date,10,"Search date",true),
    query:stringValue(body.query,10000,"Exact query",true).trim(),
    filters:stringValue(body.filters,1500,"Filters").trim(),
    records:Number(body.records),
    notes:stringValue(body.notes,2500,"Notes").trim(),
  };
  if(!/^\d{4}-\d{2}-\d{2}$/.test(result.date) || !Number.isFinite(Date.parse(result.date)) || new Date(result.date).toISOString().slice(0,10)!==result.date) throw new HttpError(400,"Enter a valid search date.");
  if (!Number.isSafeInteger(result.records)||result.records<0||result.records>10000000) throw new HttpError(400,"Enter a non-negative record count.");
  return result;
}

function cleanWorkshopBody(kind, body) {
  if(!body || typeof body!=="object" || Array.isArray(body)) throw new HttpError(400,"Add valid workshop content.");
  if(kind==="search") return cleanSearch(body);
  if(kind==="outline") {
    if(!Array.isArray(body.ids)||body.ids.length>100||new Set(body.ids).size!==body.ids.length||body.ids.some(id=>typeof id!=="string"||!safeId.test(id))) throw new HttpError(400,"Invalid section order.");
    return {ids:body.ids};
  }
  if(!Array.isArray(body.nodes)||!Array.isArray(body.edges)||body.nodes.length>100||body.edges.length>200 || JSON.stringify(body).length>120000) throw new HttpError(400,"Figure size exceeds the editor limit.");
  return body;
}

async function saveWorkshop(db,data,member){
  const {id,version}=revisionInput(data);
  if(!workshopKinds.has(data.kind)|| (data.kind==="outline" && id!=="ieee-manuscript-order") || (data.kind!=="outline" && id==="ieee-manuscript-order")) throw new HttpError(400,"Choose a supported workshop record type.");
  const title=stringValue(data.title,160,"Title",true).trim();
  const body=JSON.stringify(cleanWorkshopBody(data.kind,data.body));
  const date=new Date().toISOString();
  let row;
  if(version===0) row=await db.prepare("INSERT INTO workspace_workshop (id,kind,title,body,author,updated_at,version) VALUES (?,?,?,?,?,?,1) ON CONFLICT(id) DO NOTHING RETURNING *").bind(id,data.kind,title,body,member.name,date).first();
  else row=await db.prepare("UPDATE workspace_workshop SET title=?,body=?,author=?,updated_at=?,version=version+1 WHERE id=? AND kind=? AND version=? RETURNING *").bind(title,body,member.name,date,id,data.kind,version).first();
  if(!row) throw new HttpError(409,"A teammate changed this item. Reopen it before saving.");
  return workshopView(row);
}
