import {expect,it} from 'vitest';
import {analyzeGcodeProgram} from '../../src/gcode/analyzer';
import {DEFAULT_MANUFACTURING} from '../../src/project/model';
const stock={...DEFAULT_MANUFACTURING,stockConfigured:true,stockWidth:100,stockHeight:70,stockThickness:1.7};
const drilling=['G21 G90','M3 S10000','G0 Z5','G0 X17.5 Y7','G0 Z0.5','G1 Z-3 F30','G0 Z0.5','G0 Z5','M5','M30'].join('\n');
it('accepte le perçage à 3 mm explicitement choisi sur une plaque de 1,7 mm',()=>{
 const report=analyzeGcodeProgram(drilling,{stock,toolDiameter:.8,authorizedDepth:3});
 expect(report.errors).toEqual([]);
 expect(report.minZ).toBe(-3);
});
it('signale précisément une descente plus profonde que le réglage autorisé',()=>{
 const report=analyzeGcodeProgram(drilling.replace('Z-3','Z-3.1'),{stock,toolDiameter:.8,authorizedDepth:3});
 expect(report.errors.map(e=>e.code)).toEqual(['STOCK_DEPTH','STOCK_DEPTH']);
 expect(report.errors[0].message).toContain('3.100 mm');
 expect(report.errors[0].message).toContain('3.000 mm');
});
it('conserve les contrôles XY et les zones de fixation malgré la profondeur autorisée',()=>{
 expect(analyzeGcodeProgram(drilling.replace('X17.5','X100'),{stock,toolDiameter:.8,authorizedDepth:3}).errors.some(e=>e.code==='STOCK_LIMIT')).toBe(true);
 const guarded={...stock,forbiddenZones:[{id:'clamp',name:'Mâchoire',x:17,y:6,width:2,height:2}]};
 expect(analyzeGcodeProgram(drilling,{stock:guarded,toolDiameter:.8,authorizedDepth:3}).errors.some(e=>e.code==='FORBIDDEN_ZONE')).toBe(true);
});
it('ne déduit jamais une autorisation de profondeur du G-Code importé',()=>{
 expect(analyzeGcodeProgram(drilling,{stock,toolDiameter:.8}).errors.every(e=>e.code==='STOCK_DEPTH')).toBe(true);
 expect(analyzeGcodeProgram(drilling,{stock,toolDiameter:.8,authorizedDepth:NaN}).errors).not.toEqual([]);
});
