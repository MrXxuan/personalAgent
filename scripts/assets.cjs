const fs = require("fs")
const sharp = require("sharp")
const lucide = require("lucide")
const names = ('house newspaper layout-grid circle-check-big bookmark settings-2 settings plus x minus check calendar-days search refresh-cw chevron-right chevron-down chevrons-up-down chevron-left arrow-right arrow-up-right arrow-left sparkles external-link list-checks rows-3 panels-top-left info smartphone monitor smartphone-nfc cloud-off circle-alert wifi circle-help clock-3 globe trash-2 check-check send folder-open loader-circle pencil pin pin-off bookmark-check link-2 list-filter star circle-dot sun-moon circle-user-round user-round dot ellipse brain-circuit cpu orbit chart-no-axes-combined earth telescope briefcase-business lightbulb messages-square message-square code-xml book-open music mail calendar calculator folder file-text palette compass terminal clipboard copy icons radio file-check-2 bell flag eye eye-off menu moon cloud-sun rss zap filter list volume-2 mic mic-off pause play square paw-print cat headphones settings-2 arrow-up heart message-circle-more panel-top-open circle-stop').split(' ')
const icons={}
for(const name of names) {
 const icon=lucide[name.replace(/(^|-)([a-z0-9])/g,(_,p,c)=>c.toUpperCase())]
 if(!icon) {console.log('Unavailable',name); continue}
 icons[name]=icon.map(([tag,attrs])=>'<'+tag+' '+Object.entries(attrs).map(([k,v])=>k+'="'+v+'"').join(' ')+'/>').join('')
}
fs.writeFileSync('web/icons.js','// Lucide icons, see LUCIDE-LICENSE.txt\nconst paths = '+JSON.stringify(icons)+';\n')
;(async()=>{
 fs.mkdirSync('.work/App.iconset',{recursive:true})
 const data=fs.readFileSync('web/logo.svg')
 await sharp(data).resize(180,180).png().toFile("web/touch.png")
 for (let n of [16,32,128,256,512]) for(let scale of [1,2]){
  const size=n*scale,margin=Math.round(size*.092)
  const icon=await sharp(data,{density:180}).resize(size-margin*2,size-margin*2).png().toBuffer()
  await sharp({create:{width:size,height:size,channels:4,background:'#00000000'}}).composite([{input:icon}]).png().toFile('.work/App.iconset/icon_'+n+'x'+n+(scale>1?'@2x':'')+'.png')
 }
})()
