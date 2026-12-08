// In-memory editing history. Never roll back a server revision number.
const snapshot=figure=>structuredClone({title:figure.title,body:figure.body});
export class FigureHistory {
  constructor(figure,limit=50){this.id=figure.id;this.current=snapshot(figure);this.past=[];this.future=[];this.limit=limit;}
  record(figure){
    if(figure.id!==this.id)throw Error('Incorrect figure history.');
    const next=snapshot(figure);
    if(JSON.stringify(next)===JSON.stringify(this.current))return;
    this.past.push(this.current);
    if(this.past.length>this.limit)this.past.shift();
    this.current=next;this.future=[];
  }
  undo(){
    if(!this.past.length)return null;
    this.future.push(this.current);this.current=this.past.pop();return structuredClone(this.current);
  }
  redo(){
    if(!this.future.length)return null;
    this.past.push(this.current);this.current=this.future.pop();return structuredClone(this.current);
  }
}
