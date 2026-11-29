// Single byte range only, RFC 9110. Reject malformed or multiple ranges.
export function parseRange(header,size){
 if(header===undefined)return null;
 if(!Number.isSafeInteger(size)||size<=0||typeof header!=='string')return false;
 const m=/^bytes=(\d*)-(\d*)$/.exec(header);if(!m||!m[1]&&!m[2])return false;
 const a=m[1]?Number(m[1]):null,b=m[2]?Number(m[2]):null;
 if(a!==null&&!Number.isSafeInteger(a)||b!==null&&!Number.isSafeInteger(b))return false;
 if(a===null){if(b<=0)return false;return {start:Math.max(0,size-b),end:size-1};}
 if(a>=size||b!==null&&b<a)return false;
 return {start:a,end:b===null?size-1:Math.min(size-1,b)};
}
