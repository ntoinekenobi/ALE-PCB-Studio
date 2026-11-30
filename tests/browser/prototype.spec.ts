import { test, expect } from '@playwright/test'
import path from 'node:path'
import fs from 'node:fs/promises'

test('les cinq circuits, worker Vite réel et absence de requêtes externes',async({page})=>{
  const errors:string[]=[],external:string[]=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',r=>{if(new URL(r.url()).origin !== new URL(test.info().project.use.baseURL!).origin)external.push(r.url())})
  let workers=0;page.on('worker',()=>workers++)
  await page.goto('/?mode=qualification')
  await expect(page.getByRole('status',{name:'État du calcul'})).toHaveText('Calcul vérifié')
  for(const name of ['Pistes fines','Plan de masse','Trous PTH / NPTH','Géométries complexes']){
    await page.getByRole('button',{name:new RegExp(name)}).click()
    await expect(page.getByRole('status',{name:'État du calcul'})).toHaveText('Calcul vérifié')
    await expect(page.getByTestId('collisions')).toHaveText('0')
  }
  expect(workers).toBe(5)
  expect(errors).toEqual([]);expect(external).toEqual([])
  await page.getByRole('button',{name:/Composants traversants/}).click()
  await expect(page.getByRole('status',{name:'État du calcul'})).toHaveText('Calcul vérifié')
  await page.screenshot({path:'reports/prototype-desktop.png',fullPage:true})
})

test('paramètres invalidant le résultat, simulation du G-Code et export marqué',async({page})=>{
  await page.goto('/?mode=qualification');await expect(page.getByRole('status',{name:'État du calcul'})).toHaveText('Calcul vérifié')
  const exportButton=page.getByRole('button',{name:'Exporter le G-Code de test'})
  await page.getByLabel('Angle total',{exact:true}).fill('60')
  await expect(exportButton).toBeDisabled()
  await page.getByRole('button',{name:'Calculer l’isolation'}).click()
  await expect(page.getByRole('status',{name:'État du calcul'})).toHaveText('Calcul vérifié')
  await page.getByRole('button',{name:'Simuler',exact:true}).click()
  await expect(page.locator('output')).not.toHaveText('0 %')
  await page.getByRole('button',{name:'Pause',exact:true}).click()
  const downloadPromise=page.waitForEvent('download')
  await exportButton.click()
  const download=await downloadPromise
  expect(download.suggestedFilename()).toContain('SIMULATION-NON-VALIDE.nc')
  const text=await fs.readFile((await download.path())!,'utf8')
  expect(text).toContain('NOT VALIDATED FOR HARDWARE')
  await page.getByLabel('Profondeur nominale',{exact:true}).fill('-1')
  await page.getByRole('button',{name:'Calculer l’isolation'}).click()
  await expect(page.getByRole('alert')).toContainText('hors domaine')
  await expect(exportButton).toBeDisabled()
})

test('import réel de fichiers locaux et blocage des espaces inaccessibles',async({page})=>{
  await page.goto('/?mode=qualification');await expect(page.getByRole('status',{name:'État du calcul'})).toHaveText('Calcul vérifié')
  await page.getByLabel('Charger Gerber et Excellon').setInputFiles(['plated-nonplated.gbr','mixed-PTH.drl','mixed-NPTH.drl'].map(n=>path.resolve('public/fixtures',n)))
  await expect(page.getByRole('status',{name:'État du calcul'})).toHaveText('Calcul vérifié')
  await expect(page.locator('.metrics')).toContainText('2 / 4')
  await page.getByLabel('Charger Gerber et Excellon').setInputFiles(path.resolve('public/fixtures/narrow-gap.gbr'))
  await expect(page.getByRole('status',{name:'État du calcul'})).toHaveText('Export bloqué')
  await expect(page.getByRole('button',{name:'Exporter le G-Code de test'})).toBeDisabled()
})

test('calcul avec origines distantes bloquées et sans accès matériel',async({page,context})=>{
  await page.goto('/?mode=qualification');await expect(page.getByRole('status',{name:'État du calcul'})).toHaveText('Calcul vérifié')
  // All workers/assets are served locally. Block remote origins while leaving localhost available.
  await context.route('**/*',route=>new URL(route.request().url()).origin === new URL(test.info().project.use.baseURL!).origin?route.continue():route.abort())
  await page.getByLabel('Diamètre de l’extrémité',{exact:true}).fill('0.12')
  await page.getByRole('button',{name:'Calculer l’isolation'}).click()
  await expect(page.getByRole('status',{name:'État du calcul'})).toHaveText('Calcul vérifié')
  await expect(page.getByText('Aucun accès CNC',{exact:true})).toBeVisible()
  await expect(page.getByRole('button',{name:/connecter|palper|GRBL/i})).toHaveCount(0)
})

test('vue étroite sans débordement horizontal',async({page})=>{
  await page.setViewportSize({width:390,height:844});await page.goto('/?mode=qualification')
  await expect(page.getByRole('status',{name:'État du calcul'})).toHaveText('Calcul vérifié')
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.screenshot({path:'reports/prototype-mobile.png',fullPage:true})
})

test('annulation du worker chargé puis nouveau calcul sans résultat périmé',async({page})=>{
  await page.goto('/?mode=qualification')
  await expect(page.getByRole('status',{name:'État du calcul'})).toHaveText('Calcul vérifié')
  const started=page.waitForEvent('worker')
  await page.getByLabel('Charger Gerber et Excellon').setInputFiles(path.resolve('public/fixtures/benchmark-300-pads.gbr'))
  await started
  await page.getByRole('button',{name:'Annuler le calcul'}).click()
  await expect(page.getByRole('alert')).toContainText('Calcul annulé')
  await expect(page.getByRole('button',{name:'Exporter le G-Code de test'})).toBeDisabled()
  await page.getByRole('button',{name:/Géométries complexes/}).click()
  await expect(page.getByRole('status',{name:'État du calcul'})).toHaveText('Calcul vérifié')
  await expect(page.locator('.metrics')).toContainText('28.000 × 22.000')
  await expect(page.locator('.viewport-toolbar h2')).toHaveText('complex-shapes.gbr')
})
