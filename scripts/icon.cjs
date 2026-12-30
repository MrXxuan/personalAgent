const fs = require('fs')
const chunk=(id,data)=>{
 const header=Buffer.alloc(8)
 header.write(id)
 header.writeUInt32BE(data.length+8,4)
 return Buffer.concat([header,data])
}
const pngs=Object.entries({icp4:16,icp5:32,icp6:'32x32@2x',ic07:128,ic08:256,ic09:512,ic10:'512x512@2x'}).map(([k,v])=>chunk(k,fs.readFileSync('.work/App.iconset/icon_'+(typeof v=='string'?v:v+'x'+v)+'.png')))
fs.writeFileSync('mac/App.icns',chunk('icns',Buffer.concat(pngs)))
