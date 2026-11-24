import { calculate } from '../cam/tracemill-adapter'
import type { CamRequest, CamResponse } from '../cam/contracts'
self.onmessage = (event:MessageEvent<CamRequest>) => {
  const {id,...request}=event.data
  let response:CamResponse
  try { response={id,result:calculate(request)} }
  catch(error) { response={id,error:error instanceof Error?error.message:String(error)} }
  self.postMessage(response)
}
