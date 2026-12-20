import http from 'k6/http'
import {Rate} from 'k6/metrics'
import {check} from 'k6'
const tokens=JSON.parse(open('/data/tokens.json'))
const hits=new Rate('cache_hits')
export const options={vus:Number(__ENV.USERS||4),duration:__ENV.DURATION||'10s',summaryTrendStats:['avg','med','p(90)','p(95)','p(99)','max'],thresholds:{http_req_failed:['rate==0'],checks:['rate==1']}}
export default function(){
 const bearer=tokens[(__VU+__ITER)%tokens.length]
 const r=http.get((__ENV.BASE||'http://publication:3000')+'/result',{headers:{Authorization:'Bearer '+bearer}})
 hits.add(r.headers['X-Cache']==='HIT')
 check(r,{'published result':res=>res.status===200&&!!res.json('history.0.rank')})
}
