import fs from 'node:fs'
const rows = fs.readFileSync(process.argv[2],'utf8').trim().split(/\r?\n/).map(line=>line.split(',').map(Number))
const means = [], test = []
for (let label=0;label<4;label++) {
  const group = rows.filter(row=>row[0]===label)
  const split = Math.floor(group.length*.8)
  const train = group.slice(0,split).map(row=>features(row.slice(1)))
  means.push(train[0].map((_,index)=>train.reduce((sum,row)=>sum+row[index],0)/train.length))
  test.push(...group.slice(split))
}
function features(row) {
  const radius = index=>Math.hypot(row[index*2],row[index*2+1])
  return [4,8,12,16,20].map(index=>radius(index)/Math.max(.001,radius(index-2)))
}
let correct=0
for(const [label,...coords] of test){
  const input=features(coords)
  const scores=means.map(mean=>Math.hypot(...mean.map((value,index)=>value-input[index])))
  if(scores.indexOf(Math.min(...scores))===label) correct++
}
console.log({rows:rows.length,test:test.length,correct})
fs.writeFileSync('pose-model.mjs','export default '+JSON.stringify(means)+'\n')
