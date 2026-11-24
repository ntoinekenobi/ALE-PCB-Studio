"""Original analytical ALP-0B fixtures. Reproducible, no external PCB assets."""
from pathlib import Path
import json

root = Path(__file__).resolve().parents[1] / 'public/fixtures'
root.mkdir(parents=True, exist_ok=True)
header = 'G04 ALE PCB Studio analytical fixture*\n%FSLAX46Y46*%\n%MOMM*%\n%LPD*%\n'
def xy(x,y): return f'X{round(x*1e6):d}Y{round(y*1e6):d}'
def flash(x,y): return xy(x,y)+'D03*\n'
def region(points):
    return 'G36*\n'+xy(*points[0])+'D02*\n'+''.join(xy(*p)+'D01*\n' for p in points[1:]+[points[0]])+'G37*\n'
def rect(x0,y0,x1,y1): return region([(x0,y0),(x1,y0),(x1,y1),(x0,y1)])
def write(name, body): (root/(name+'.gbr')).write_text(header+body+'M02*\n')

write('through-hole', '%ADD10C,2*%\n%ADD11C,0.5*%\nD10*\n'+''.join(flash(x,y) for x,y in [(5,5),(15,5),(5,15),(15,15)])+'D11*\nG01*\n'+xy(5,5)+'D02*\n'+xy(15,5)+'D01*\n'+xy(5,15)+'D02*\n'+xy(15,15)+'D01*\n')
write('fine-traces', rect(5,5,25,5.2)+rect(5,5.4,25,5.6))
write('ground-plane', rect(2,2,28,22)+'%LPC*%\n'+rect(8,7,22,17)+'%LPD*%\n'+rect(11,10,19,14))
write('plated-nonplated', '%ADD10C,3X0.8*%\nD10*\n'+flash(5,5)+flash(15,5))
write('complex-shapes', '%AMRECT*21,1,2,1,0,0,30*%\n%ADD10RECT*%\n%ADD11P,3X5X30*%\n%ADD12O,3X1.5*%\n%ADD13C,0.3*%\nD10*\n'+flash(7,6)+'D11*\n'+flash(13,6)+'D12*\n'+flash(7,12)+rect(2,2,4,4)+rect(28,22,30,24)+region([(12,12),(22,12),(18,12.4),(22,19),(12,19)])+'D13*\nG75*\n'+xy(21,7)+'D02*\nG03'+xy(21,7)+'I2000000J0D01*\nG01*\n')
write('narrow-gap', rect(5,5,15,5.2)+rect(5,5.24,15,5.44))
body='%ADD10C,1.2*%\n%ADD11C,0.2*%\nD10*\n'
for row in range(15):
    for col in range(20): body+=flash(3+col*3,3+row*3)
body+='D11*\nG01*\n'
for row in range(15): body+=xy(3,3+row*3)+'D02*\n'+xy(60,3+row*3)+'D01*\n'
write('benchmark-300-pads',body)

def drill(name,plated,diameter,pts):
    text=f'M48\n;FILE_FORMAT=3:3\n;TYPE={"PLATED" if plated else "NON_PLATED"}\nMETRIC,TZ\nT01C{diameter}\n%\nT01\n'
    text+=''.join(f'X{x:.3f}Y{y:.3f}\n' for x,y in pts)+'M30\n'
    (root/name).write_text(text)
drill('through-hole-PTH.drl',True,0.8,[(5,5),(15,5),(5,15),(15,15)])
drill('mixed-PTH.drl',True,0.8,[(5,5),(15,5)])
drill('mixed-NPTH.drl',False,2.0,[(5,15),(15,15)])
fixtures=[
 {'id':'through-hole','name':'Composants traversants','description':'4 pastilles, 2 pistes, 4 perçages PTH','bounds':[4,4,16,16],'drills':['through-hole-PTH.drl'],'holes':4},
 {'id':'fine-traces','name':'Pistes fines','description':'Pistes de 0,20 mm ; intervalle de 0,20 mm','bounds':[5,5,25,5.6],'area':8,'drills':[],'holes':0},
 {'id':'ground-plane','name':'Plan de masse','description':'Polarités, évidement et îlot cuivre imbriqué','bounds':[2,2,28,22],'area':412,'drills':[],'holes':0},
 {'id':'plated-nonplated','name':'Trous PTH / NPTH','description':'2 trous métallisés et 2 trous non métallisés','bounds':[3.5,3.5,16.5,6.5],'drills':['mixed-PTH.drl','mixed-NPTH.drl'],'holes':4},
 {'id':'complex-shapes','name':'Géométries complexes','description':'Macro tournée, arc, oblong, polygone et angle aigu','bounds':[2,2,30,24],'drills':[],'holes':0}
]
(root.parents[1]/'src/data/fixture-manifest.json').write_text(json.dumps(fixtures,ensure_ascii=False,indent=2)+'\n')
print('Five qualification circuits, two stress/negative fixtures, three drill files generated.')
