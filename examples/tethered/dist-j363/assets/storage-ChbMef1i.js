function o(l,u,i,f="unreadable"){for(let e=1;;e++){const n=`${u}.${f}${e>1?`.${e}`:""}`,t=l.getItem(n);if(t===null&&l.setItem(n,i),t===null||t===i)return n}}export{o as k};
