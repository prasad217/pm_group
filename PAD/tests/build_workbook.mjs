import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {Workbook,SpreadsheetFile} from '@oai/artifact-tool';
const root=fileURLToPath(new URL('../',import.meta.url));
const workbook=Workbook.create();const sheet=workbook.worksheets.add('Permission Groups');
const headers=['Group Name','Granted / Target','User Type','Static or Dynamic','Locked','Choose Group Members — People Pool','Member Values','Exclude these people from the group'];
const rows=[
 ['DEMO_RBP_001','Granted','Employee','Dynamic','No','Username','Synthetic Employee One; Synthetic Employee Two',''],
 ['DEMO_RBP_002','Target','Employee','Dynamic','No','Username','id:DEMO_001; id:DEMO_002; id:DEMO_001',''],
 ['DEMO_RBP_003','Granted / Target','Employee','Dynamic','No','User','username:demo.one; username:demo.two','']
];
sheet.getRange('A1:H4').values=[headers,...rows];sheet.showGridLines=false;
sheet.getRange('A1:H4').format.font={name:'Helvetica Neue',size:10};
sheet.getRange('A1:H4').format.verticalAlignment='center';
sheet.getRange('A1:H1').format.fill='#F2F2F2';sheet.getRange('A1:H1').format.font.bold=true;
sheet.getRange('A1:H1').format.horizontalAlignment='center';sheet.getRange('A1:H1').format.wrapText=true;
sheet.getRange('A1:H1').format.rowHeight=44;
sheet.getRange('A2:H4').format.fill='#FFF8E1';sheet.getRange('A2:H4').format.rowHeight=28;
sheet.getRange('A2:H4').format.numberFormat='@';sheet.getRange('A2:H4').format.wrapText=true;
for(const [c,w] of Object.entries({A:25,B:23,C:14,D:22,E:12,F:35,G:63,H:37}))sheet.getRange(c+'1:'+c+'4').format.columnWidth=w;
sheet.freezePanes.freezeRows(1);sheet.freezePanes.freezeColumns(1);
for(const [col,values] of Object.entries({B:['Granted','Target','Granted / Target'],C:['Employee'],D:['Dynamic'],E:['No'],F:['Username','User']}))sheet.getRange(col+'2:'+col+'501').dataValidation={rule:{type:'list',values}};
workbook.recalculate();await fs.mkdir(root+'templates',{recursive:true});await fs.mkdir(root+'results',{recursive:true});
console.log((await workbook.inspect({kind:'table',range:'Permission Groups!A1:H4',include:'values',tableMaxRows:5,tableMaxCols:8,maxChars:4000})).ndjson);
await fs.writeFile(root+'results/workbook-preview.png',new Uint8Array(await (await workbook.render({sheetName:sheet.name,range:'A1:H4',scale:1.5,format:'png'})).arrayBuffer()));
await (await SpreadsheetFile.exportXlsx(workbook)).save(root+'templates/SyntheticPermissionGroups.xlsx');
