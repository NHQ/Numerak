var e=Object.create,t=Object.defineProperty,n=Object.getOwnPropertyDescriptor,r=Object.getOwnPropertyNames,i=Object.getPrototypeOf,a=Object.prototype.hasOwnProperty,o=(e,t)=>()=>(t||(e((t={exports:{}}).exports,t),e=null),t.exports),s=(e,i,o,s)=>{if(i&&typeof i==`object`||typeof i==`function`)for(var c=r(i),l=0,u=c.length,d;l<u;l++)d=c[l],!a.call(e,d)&&d!==o&&t(e,d,{get:(e=>i[e]).bind(null,d),enumerable:!(s=n(i,d))||s.enumerable});return e},c=(n,r,a)=>(a=n==null?{}:e(i(n)),s(r||!n||!n.__esModule?t(a,`default`,{value:n,enumerable:!0}):a,n));(function(){let e=document.createElement(`link`).relList;if(e&&e.supports&&e.supports(`modulepreload`))return;for(let e of document.querySelectorAll(`link[rel="modulepreload"]`))n(e);new MutationObserver(e=>{for(let t of e)if(t.type===`childList`)for(let e of t.addedNodes)e.tagName===`LINK`&&e.rel===`modulepreload`&&n(e)}).observe(document,{childList:!0,subtree:!0});function t(e){let t={};return e.integrity&&(t.integrity=e.integrity),e.referrerPolicy&&(t.referrerPolicy=e.referrerPolicy),e.crossOrigin===`use-credentials`?t.credentials=`include`:e.crossOrigin===`anonymous`?t.credentials=`omit`:t.credentials=`same-origin`,t}function n(e){if(e.ep)return;e.ep=!0;let n=t(e);fetch(e.href,n)}})();var l=o((e=>{var t=Symbol.for(`react.transitional.element`),n=Symbol.for(`react.portal`),r=Symbol.for(`react.fragment`),i=Symbol.for(`react.strict_mode`),a=Symbol.for(`react.profiler`),o=Symbol.for(`react.consumer`),s=Symbol.for(`react.context`),c=Symbol.for(`react.forward_ref`),l=Symbol.for(`react.suspense`),u=Symbol.for(`react.memo`),d=Symbol.for(`react.lazy`),f=Symbol.for(`react.activity`),p=Symbol.iterator;function m(e){return typeof e!=`object`||!e?null:(e=p&&e[p]||e[`@@iterator`],typeof e==`function`?e:null)}var h={isMounted:function(){return!1},enqueueForceUpdate:function(){},enqueueReplaceState:function(){},enqueueSetState:function(){}},g=Object.assign,_={};function v(e,t,n){this.props=e,this.context=t,this.refs=_,this.updater=n||h}v.prototype.isReactComponent={},v.prototype.setState=function(e,t){if(typeof e!=`object`&&typeof e!=`function`&&e!=null)throw Error(`takes an object of state variables to update or a function which returns an object of state variables.`);this.updater.enqueueSetState(this,e,t,`setState`)},v.prototype.forceUpdate=function(e){this.updater.enqueueForceUpdate(this,e,`forceUpdate`)};function y(){}y.prototype=v.prototype;function b(e,t,n){this.props=e,this.context=t,this.refs=_,this.updater=n||h}var x=b.prototype=new y;x.constructor=b,g(x,v.prototype),x.isPureReactComponent=!0;var S=Array.isArray;function C(){}var w={H:null,A:null,T:null,S:null},T=Object.prototype.hasOwnProperty;function E(e,n,r){var i=r.ref;return{$$typeof:t,type:e,key:n,ref:i===void 0?null:i,props:r}}function D(e,t){return E(e.type,t,e.props)}function O(e){return typeof e==`object`&&!!e&&e.$$typeof===t}function k(e){var t={"=":`=0`,":":`=2`};return`$`+e.replace(/[=:]/g,function(e){return t[e]})}var ee=/\/+/g;function te(e,t){return typeof e==`object`&&e&&e.key!=null?k(``+e.key):t.toString(36)}function A(e){switch(e.status){case`fulfilled`:return e.value;case`rejected`:throw e.reason;default:switch(typeof e.status==`string`?e.then(C,C):(e.status=`pending`,e.then(function(t){e.status===`pending`&&(e.status=`fulfilled`,e.value=t)},function(t){e.status===`pending`&&(e.status=`rejected`,e.reason=t)})),e.status){case`fulfilled`:return e.value;case`rejected`:throw e.reason}}throw e}function j(e,r,i,a,o){var s=typeof e;(s===`undefined`||s===`boolean`)&&(e=null);var c=!1;if(e===null)c=!0;else switch(s){case`bigint`:case`string`:case`number`:c=!0;break;case`object`:switch(e.$$typeof){case t:case n:c=!0;break;case d:return c=e._init,j(c(e._payload),r,i,a,o)}}if(c)return o=o(e),c=a===``?`.`+te(e,0):a,S(o)?(i=``,c!=null&&(i=c.replace(ee,`$&/`)+`/`),j(o,r,i,``,function(e){return e})):o!=null&&(O(o)&&(o=D(o,i+(o.key==null||e&&e.key===o.key?``:(``+o.key).replace(ee,`$&/`)+`/`)+c)),r.push(o)),1;c=0;var l=a===``?`.`:a+`:`;if(S(e))for(var u=0;u<e.length;u++)a=e[u],s=l+te(a,u),c+=j(a,r,i,s,o);else if(u=m(e),typeof u==`function`)for(e=u.call(e),u=0;!(a=e.next()).done;)a=a.value,s=l+te(a,u++),c+=j(a,r,i,s,o);else if(s===`object`){if(typeof e.then==`function`)return j(A(e),r,i,a,o);throw r=String(e),Error(`Objects are not valid as a React child (found: `+(r===`[object Object]`?`object with keys {`+Object.keys(e).join(`, `)+`}`:r)+`). If you meant to render a collection of children, use an array instead.`)}return c}function M(e,t,n){if(e==null)return e;var r=[],i=0;return j(e,r,``,``,function(e){return t.call(n,e,i++)}),r}function N(e){if(e._status===-1){var t=e._result;t=t(),t.then(function(t){(e._status===0||e._status===-1)&&(e._status=1,e._result=t)},function(t){(e._status===0||e._status===-1)&&(e._status=2,e._result=t)}),e._status===-1&&(e._status=0,e._result=t)}if(e._status===1)return e._result.default;throw e._result}var P=typeof reportError==`function`?reportError:function(e){if(typeof window==`object`&&typeof window.ErrorEvent==`function`){var t=new window.ErrorEvent(`error`,{bubbles:!0,cancelable:!0,message:typeof e==`object`&&e&&typeof e.message==`string`?String(e.message):String(e),error:e});if(!window.dispatchEvent(t))return}else if(typeof process==`object`&&typeof process.emit==`function`){process.emit(`uncaughtException`,e);return}console.error(e)},F={map:M,forEach:function(e,t,n){M(e,function(){t.apply(this,arguments)},n)},count:function(e){var t=0;return M(e,function(){t++}),t},toArray:function(e){return M(e,function(e){return e})||[]},only:function(e){if(!O(e))throw Error(`React.Children.only expected to receive a single React element child.`);return e}};e.Activity=f,e.Children=F,e.Component=v,e.Fragment=r,e.Profiler=a,e.PureComponent=b,e.StrictMode=i,e.Suspense=l,e.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE=w,e.__COMPILER_RUNTIME={__proto__:null,c:function(e){return w.H.useMemoCache(e)}},e.cache=function(e){return function(){return e.apply(null,arguments)}},e.cacheSignal=function(){return null},e.cloneElement=function(e,t,n){if(e==null)throw Error(`The argument must be a React element, but you passed `+e+`.`);var r=g({},e.props),i=e.key;if(t!=null)for(a in t.key!==void 0&&(i=``+t.key),t)!T.call(t,a)||a===`key`||a===`__self`||a===`__source`||a===`ref`&&t.ref===void 0||(r[a]=t[a]);var a=arguments.length-2;if(a===1)r.children=n;else if(1<a){for(var o=Array(a),s=0;s<a;s++)o[s]=arguments[s+2];r.children=o}return E(e.type,i,r)},e.createContext=function(e){return e={$$typeof:s,_currentValue:e,_currentValue2:e,_threadCount:0,Provider:null,Consumer:null},e.Provider=e,e.Consumer={$$typeof:o,_context:e},e},e.createElement=function(e,t,n){var r,i={},a=null;if(t!=null)for(r in t.key!==void 0&&(a=``+t.key),t)T.call(t,r)&&r!==`key`&&r!==`__self`&&r!==`__source`&&(i[r]=t[r]);var o=arguments.length-2;if(o===1)i.children=n;else if(1<o){for(var s=Array(o),c=0;c<o;c++)s[c]=arguments[c+2];i.children=s}if(e&&e.defaultProps)for(r in o=e.defaultProps,o)i[r]===void 0&&(i[r]=o[r]);return E(e,a,i)},e.createRef=function(){return{current:null}},e.forwardRef=function(e){return{$$typeof:c,render:e}},e.isValidElement=O,e.lazy=function(e){return{$$typeof:d,_payload:{_status:-1,_result:e},_init:N}},e.memo=function(e,t){return{$$typeof:u,type:e,compare:t===void 0?null:t}},e.startTransition=function(e){var t=w.T,n={};w.T=n;try{var r=e(),i=w.S;i!==null&&i(n,r),typeof r==`object`&&r&&typeof r.then==`function`&&r.then(C,P)}catch(e){P(e)}finally{t!==null&&n.types!==null&&(t.types=n.types),w.T=t}},e.unstable_useCacheRefresh=function(){return w.H.useCacheRefresh()},e.use=function(e){return w.H.use(e)},e.useActionState=function(e,t,n){return w.H.useActionState(e,t,n)},e.useCallback=function(e,t){return w.H.useCallback(e,t)},e.useContext=function(e){return w.H.useContext(e)},e.useDebugValue=function(){},e.useDeferredValue=function(e,t){return w.H.useDeferredValue(e,t)},e.useEffect=function(e,t){return w.H.useEffect(e,t)},e.useEffectEvent=function(e){return w.H.useEffectEvent(e)},e.useId=function(){return w.H.useId()},e.useImperativeHandle=function(e,t,n){return w.H.useImperativeHandle(e,t,n)},e.useInsertionEffect=function(e,t){return w.H.useInsertionEffect(e,t)},e.useLayoutEffect=function(e,t){return w.H.useLayoutEffect(e,t)},e.useMemo=function(e,t){return w.H.useMemo(e,t)},e.useOptimistic=function(e,t){return w.H.useOptimistic(e,t)},e.useReducer=function(e,t,n){return w.H.useReducer(e,t,n)},e.useRef=function(e){return w.H.useRef(e)},e.useState=function(e){return w.H.useState(e)},e.useSyncExternalStore=function(e,t,n){return w.H.useSyncExternalStore(e,t,n)},e.useTransition=function(){return w.H.useTransition()},e.version=`19.2.7`})),u=o(((e,t)=>{t.exports=l()})),d=o((e=>{function t(e,t){var n=e.length;e.push(t);a:for(;0<n;){var r=n-1>>>1,a=e[r];if(0<i(a,t))e[r]=t,e[n]=a,n=r;else break a}}function n(e){return e.length===0?null:e[0]}function r(e){if(e.length===0)return null;var t=e[0],n=e.pop();if(n!==t){e[0]=n;a:for(var r=0,a=e.length,o=a>>>1;r<o;){var s=2*(r+1)-1,c=e[s],l=s+1,u=e[l];if(0>i(c,n))l<a&&0>i(u,c)?(e[r]=u,e[l]=n,r=l):(e[r]=c,e[s]=n,r=s);else if(l<a&&0>i(u,n))e[r]=u,e[l]=n,r=l;else break a}}return t}function i(e,t){var n=e.sortIndex-t.sortIndex;return n===0?e.id-t.id:n}if(e.unstable_now=void 0,typeof performance==`object`&&typeof performance.now==`function`){var a=performance;e.unstable_now=function(){return a.now()}}else{var o=Date,s=o.now();e.unstable_now=function(){return o.now()-s}}var c=[],l=[],u=1,d=null,f=3,p=!1,m=!1,h=!1,g=!1,_=typeof setTimeout==`function`?setTimeout:null,v=typeof clearTimeout==`function`?clearTimeout:null,y=typeof setImmediate<`u`?setImmediate:null;function b(e){for(var i=n(l);i!==null;){if(i.callback===null)r(l);else if(i.startTime<=e)r(l),i.sortIndex=i.expirationTime,t(c,i);else break;i=n(l)}}function x(e){if(h=!1,b(e),!m)if(n(c)!==null)m=!0,S||(S=!0,O());else{var t=n(l);t!==null&&te(x,t.startTime-e)}}var S=!1,C=-1,w=5,T=-1;function E(){return g?!0:!(e.unstable_now()-T<w)}function D(){if(g=!1,S){var t=e.unstable_now();T=t;var i=!0;try{a:{m=!1,h&&(h=!1,v(C),C=-1),p=!0;var a=f;try{b:{for(b(t),d=n(c);d!==null&&!(d.expirationTime>t&&E());){var o=d.callback;if(typeof o==`function`){d.callback=null,f=d.priorityLevel;var s=o(d.expirationTime<=t);if(t=e.unstable_now(),typeof s==`function`){d.callback=s,b(t),i=!0;break b}d===n(c)&&r(c),b(t)}else r(c);d=n(c)}if(d!==null)i=!0;else{var u=n(l);u!==null&&te(x,u.startTime-t),i=!1}}break a}finally{d=null,f=a,p=!1}i=void 0}}finally{i?O():S=!1}}}var O;if(typeof y==`function`)O=function(){y(D)};else if(typeof MessageChannel<`u`){var k=new MessageChannel,ee=k.port2;k.port1.onmessage=D,O=function(){ee.postMessage(null)}}else O=function(){_(D,0)};function te(t,n){C=_(function(){t(e.unstable_now())},n)}e.unstable_IdlePriority=5,e.unstable_ImmediatePriority=1,e.unstable_LowPriority=4,e.unstable_NormalPriority=3,e.unstable_Profiling=null,e.unstable_UserBlockingPriority=2,e.unstable_cancelCallback=function(e){e.callback=null},e.unstable_forceFrameRate=function(e){0>e||125<e?console.error(`forceFrameRate takes a positive int between 0 and 125, forcing frame rates higher than 125 fps is not supported`):w=0<e?Math.floor(1e3/e):5},e.unstable_getCurrentPriorityLevel=function(){return f},e.unstable_next=function(e){switch(f){case 1:case 2:case 3:var t=3;break;default:t=f}var n=f;f=t;try{return e()}finally{f=n}},e.unstable_requestPaint=function(){g=!0},e.unstable_runWithPriority=function(e,t){switch(e){case 1:case 2:case 3:case 4:case 5:break;default:e=3}var n=f;f=e;try{return t()}finally{f=n}},e.unstable_scheduleCallback=function(r,i,a){var o=e.unstable_now();switch(typeof a==`object`&&a?(a=a.delay,a=typeof a==`number`&&0<a?o+a:o):a=o,r){case 1:var s=-1;break;case 2:s=250;break;case 5:s=1073741823;break;case 4:s=1e4;break;default:s=5e3}return s=a+s,r={id:u++,callback:i,priorityLevel:r,startTime:a,expirationTime:s,sortIndex:-1},a>o?(r.sortIndex=a,t(l,r),n(c)===null&&r===n(l)&&(h?(v(C),C=-1):h=!0,te(x,a-o))):(r.sortIndex=s,t(c,r),m||p||(m=!0,S||(S=!0,O()))),r},e.unstable_shouldYield=E,e.unstable_wrapCallback=function(e){var t=f;return function(){var n=f;f=t;try{return e.apply(this,arguments)}finally{f=n}}}})),f=o(((e,t)=>{t.exports=d()})),p=o((e=>{var t=u();function n(e){var t=`https://react.dev/errors/`+e;if(1<arguments.length){t+=`?args[]=`+encodeURIComponent(arguments[1]);for(var n=2;n<arguments.length;n++)t+=`&args[]=`+encodeURIComponent(arguments[n])}return`Minified React error #`+e+`; visit `+t+` for the full message or use the non-minified dev environment for full errors and additional helpful warnings.`}function r(){}var i={d:{f:r,r:function(){throw Error(n(522))},D:r,C:r,L:r,m:r,X:r,S:r,M:r},p:0,findDOMNode:null},a=Symbol.for(`react.portal`);function o(e,t,n){var r=3<arguments.length&&arguments[3]!==void 0?arguments[3]:null;return{$$typeof:a,key:r==null?null:``+r,children:e,containerInfo:t,implementation:n}}var s=t.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;function c(e,t){if(e===`font`)return``;if(typeof t==`string`)return t===`use-credentials`?t:``}e.__DOM_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE=i,e.createPortal=function(e,t){var r=2<arguments.length&&arguments[2]!==void 0?arguments[2]:null;if(!t||t.nodeType!==1&&t.nodeType!==9&&t.nodeType!==11)throw Error(n(299));return o(e,t,null,r)},e.flushSync=function(e){var t=s.T,n=i.p;try{if(s.T=null,i.p=2,e)return e()}finally{s.T=t,i.p=n,i.d.f()}},e.preconnect=function(e,t){typeof e==`string`&&(t?(t=t.crossOrigin,t=typeof t==`string`?t===`use-credentials`?t:``:void 0):t=null,i.d.C(e,t))},e.prefetchDNS=function(e){typeof e==`string`&&i.d.D(e)},e.preinit=function(e,t){if(typeof e==`string`&&t&&typeof t.as==`string`){var n=t.as,r=c(n,t.crossOrigin),a=typeof t.integrity==`string`?t.integrity:void 0,o=typeof t.fetchPriority==`string`?t.fetchPriority:void 0;n===`style`?i.d.S(e,typeof t.precedence==`string`?t.precedence:void 0,{crossOrigin:r,integrity:a,fetchPriority:o}):n===`script`&&i.d.X(e,{crossOrigin:r,integrity:a,fetchPriority:o,nonce:typeof t.nonce==`string`?t.nonce:void 0})}},e.preinitModule=function(e,t){if(typeof e==`string`)if(typeof t==`object`&&t){if(t.as==null||t.as===`script`){var n=c(t.as,t.crossOrigin);i.d.M(e,{crossOrigin:n,integrity:typeof t.integrity==`string`?t.integrity:void 0,nonce:typeof t.nonce==`string`?t.nonce:void 0})}}else t??i.d.M(e)},e.preload=function(e,t){if(typeof e==`string`&&typeof t==`object`&&t&&typeof t.as==`string`){var n=t.as,r=c(n,t.crossOrigin);i.d.L(e,n,{crossOrigin:r,integrity:typeof t.integrity==`string`?t.integrity:void 0,nonce:typeof t.nonce==`string`?t.nonce:void 0,type:typeof t.type==`string`?t.type:void 0,fetchPriority:typeof t.fetchPriority==`string`?t.fetchPriority:void 0,referrerPolicy:typeof t.referrerPolicy==`string`?t.referrerPolicy:void 0,imageSrcSet:typeof t.imageSrcSet==`string`?t.imageSrcSet:void 0,imageSizes:typeof t.imageSizes==`string`?t.imageSizes:void 0,media:typeof t.media==`string`?t.media:void 0})}},e.preloadModule=function(e,t){if(typeof e==`string`)if(t){var n=c(t.as,t.crossOrigin);i.d.m(e,{as:typeof t.as==`string`&&t.as!==`script`?t.as:void 0,crossOrigin:n,integrity:typeof t.integrity==`string`?t.integrity:void 0})}else i.d.m(e)},e.requestFormReset=function(e){i.d.r(e)},e.unstable_batchedUpdates=function(e,t){return e(t)},e.useFormState=function(e,t,n){return s.H.useFormState(e,t,n)},e.useFormStatus=function(){return s.H.useHostTransitionStatus()},e.version=`19.2.7`})),m=o(((e,t)=>{function n(){if(!(typeof __REACT_DEVTOOLS_GLOBAL_HOOK__>`u`||typeof __REACT_DEVTOOLS_GLOBAL_HOOK__.checkDCE!=`function`))try{__REACT_DEVTOOLS_GLOBAL_HOOK__.checkDCE(n)}catch(e){console.error(e)}}n(),t.exports=p()})),h=o((e=>{var t=f(),n=u(),r=m();function i(e){var t=`https://react.dev/errors/`+e;if(1<arguments.length){t+=`?args[]=`+encodeURIComponent(arguments[1]);for(var n=2;n<arguments.length;n++)t+=`&args[]=`+encodeURIComponent(arguments[n])}return`Minified React error #`+e+`; visit `+t+` for the full message or use the non-minified dev environment for full errors and additional helpful warnings.`}function a(e){return!(!e||e.nodeType!==1&&e.nodeType!==9&&e.nodeType!==11)}function o(e){var t=e,n=e;if(e.alternate)for(;t.return;)t=t.return;else{e=t;do t=e,t.flags&4098&&(n=t.return),e=t.return;while(e)}return t.tag===3?n:null}function s(e){if(e.tag===13){var t=e.memoizedState;if(t===null&&(e=e.alternate,e!==null&&(t=e.memoizedState)),t!==null)return t.dehydrated}return null}function c(e){if(e.tag===31){var t=e.memoizedState;if(t===null&&(e=e.alternate,e!==null&&(t=e.memoizedState)),t!==null)return t.dehydrated}return null}function l(e){if(o(e)!==e)throw Error(i(188))}function d(e){var t=e.alternate;if(!t){if(t=o(e),t===null)throw Error(i(188));return t===e?e:null}for(var n=e,r=t;;){var a=n.return;if(a===null)break;var s=a.alternate;if(s===null){if(r=a.return,r!==null){n=r;continue}break}if(a.child===s.child){for(s=a.child;s;){if(s===n)return l(a),e;if(s===r)return l(a),t;s=s.sibling}throw Error(i(188))}if(n.return!==r.return)n=a,r=s;else{for(var c=!1,u=a.child;u;){if(u===n){c=!0,n=a,r=s;break}if(u===r){c=!0,r=a,n=s;break}u=u.sibling}if(!c){for(u=s.child;u;){if(u===n){c=!0,n=s,r=a;break}if(u===r){c=!0,r=s,n=a;break}u=u.sibling}if(!c)throw Error(i(189))}}if(n.alternate!==r)throw Error(i(190))}if(n.tag!==3)throw Error(i(188));return n.stateNode.current===n?e:t}function p(e){var t=e.tag;if(t===5||t===26||t===27||t===6)return e;for(e=e.child;e!==null;){if(t=p(e),t!==null)return t;e=e.sibling}return null}var h=Object.assign,g=Symbol.for(`react.element`),_=Symbol.for(`react.transitional.element`),v=Symbol.for(`react.portal`),y=Symbol.for(`react.fragment`),b=Symbol.for(`react.strict_mode`),x=Symbol.for(`react.profiler`),S=Symbol.for(`react.consumer`),C=Symbol.for(`react.context`),w=Symbol.for(`react.forward_ref`),T=Symbol.for(`react.suspense`),E=Symbol.for(`react.suspense_list`),D=Symbol.for(`react.memo`),O=Symbol.for(`react.lazy`),k=Symbol.for(`react.activity`),ee=Symbol.for(`react.memo_cache_sentinel`),te=Symbol.iterator;function A(e){return typeof e!=`object`||!e?null:(e=te&&e[te]||e[`@@iterator`],typeof e==`function`?e:null)}var j=Symbol.for(`react.client.reference`);function M(e){if(e==null)return null;if(typeof e==`function`)return e.$$typeof===j?null:e.displayName||e.name||null;if(typeof e==`string`)return e;switch(e){case y:return`Fragment`;case x:return`Profiler`;case b:return`StrictMode`;case T:return`Suspense`;case E:return`SuspenseList`;case k:return`Activity`}if(typeof e==`object`)switch(e.$$typeof){case v:return`Portal`;case C:return e.displayName||`Context`;case S:return(e._context.displayName||`Context`)+`.Consumer`;case w:var t=e.render;return e=e.displayName,e||=(e=t.displayName||t.name||``,e===``?`ForwardRef`:`ForwardRef(`+e+`)`),e;case D:return t=e.displayName||null,t===null?M(e.type)||`Memo`:t;case O:t=e._payload,e=e._init;try{return M(e(t))}catch{}}return null}var N=Array.isArray,P=n.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE,F=r.__DOM_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE,ne={pending:!1,data:null,method:null,action:null},re=[],ie=-1;function ae(e){return{current:e}}function I(e){0>ie||(e.current=re[ie],re[ie]=null,ie--)}function L(e,t){ie++,re[ie]=e.current,e.current=t}var oe=ae(null),se=ae(null),ce=ae(null),le=ae(null);function ue(e,t){switch(L(ce,t),L(se,e),L(oe,null),t.nodeType){case 9:case 11:e=(e=t.documentElement)&&(e=e.namespaceURI)?Vd(e):0;break;default:if(e=t.tagName,t=t.namespaceURI)t=Vd(t),e=Hd(t,e);else switch(e){case`svg`:e=1;break;case`math`:e=2;break;default:e=0}}I(oe),L(oe,e)}function de(){I(oe),I(se),I(ce)}function fe(e){e.memoizedState!==null&&L(le,e);var t=oe.current,n=Hd(t,e.type);t!==n&&(L(se,e),L(oe,n))}function pe(e){se.current===e&&(I(oe),I(se)),le.current===e&&(I(le),Qf._currentValue=ne)}var me,he;function ge(e){if(me===void 0)try{throw Error()}catch(e){var t=e.stack.trim().match(/\n( *(at )?)/);me=t&&t[1]||``,he=-1<e.stack.indexOf(`
    at`)?` (<anonymous>)`:-1<e.stack.indexOf(`@`)?`@unknown:0:0`:``}return`
`+me+e+he}var _e=!1;function ve(e,t){if(!e||_e)return``;_e=!0;var n=Error.prepareStackTrace;Error.prepareStackTrace=void 0;try{var r={DetermineComponentFrameRoot:function(){try{if(t){var n=function(){throw Error()};if(Object.defineProperty(n.prototype,"props",{set:function(){throw Error()}}),typeof Reflect==`object`&&Reflect.construct){try{Reflect.construct(n,[])}catch(e){var r=e}Reflect.construct(e,[],n)}else{try{n.call()}catch(e){r=e}e.call(n.prototype)}}else{try{throw Error()}catch(e){r=e}(n=e())&&typeof n.catch==`function`&&n.catch(function(){})}}catch(e){if(e&&r&&typeof e.stack==`string`)return[e.stack,r.stack]}return[null,null]}};r.DetermineComponentFrameRoot.displayName=`DetermineComponentFrameRoot`;var i=Object.getOwnPropertyDescriptor(r.DetermineComponentFrameRoot,`name`);i&&i.configurable&&Object.defineProperty(r.DetermineComponentFrameRoot,"name",{value:`DetermineComponentFrameRoot`});var a=r.DetermineComponentFrameRoot(),o=a[0],s=a[1];if(o&&s){var c=o.split(`
`),l=s.split(`
`);for(i=r=0;r<c.length&&!c[r].includes(`DetermineComponentFrameRoot`);)r++;for(;i<l.length&&!l[i].includes(`DetermineComponentFrameRoot`);)i++;if(r===c.length||i===l.length)for(r=c.length-1,i=l.length-1;1<=r&&0<=i&&c[r]!==l[i];)i--;for(;1<=r&&0<=i;r--,i--)if(c[r]!==l[i]){if(r!==1||i!==1)do if(r--,i--,0>i||c[r]!==l[i]){var u=`
`+c[r].replace(` at new `,` at `);return e.displayName&&u.includes(`<anonymous>`)&&(u=u.replace(`<anonymous>`,e.displayName)),u}while(1<=r&&0<=i);break}}}finally{_e=!1,Error.prepareStackTrace=n}return(n=e?e.displayName||e.name:``)?ge(n):``}function R(e,t){switch(e.tag){case 26:case 27:case 5:return ge(e.type);case 16:return ge(`Lazy`);case 13:return e.child!==t&&t!==null?ge(`Suspense Fallback`):ge(`Suspense`);case 19:return ge(`SuspenseList`);case 0:case 15:return ve(e.type,!1);case 11:return ve(e.type.render,!1);case 1:return ve(e.type,!0);case 31:return ge(`Activity`);default:return``}}function ye(e){try{var t=``,n=null;do t+=R(e,n),n=e,e=e.return;while(e);return t}catch(e){return`
Error generating stack: `+e.message+`
`+e.stack}}var be=Object.prototype.hasOwnProperty,xe=t.unstable_scheduleCallback,Se=t.unstable_cancelCallback,Ce=t.unstable_shouldYield,we=t.unstable_requestPaint,Te=t.unstable_now,Ee=t.unstable_getCurrentPriorityLevel,De=t.unstable_ImmediatePriority,Oe=t.unstable_UserBlockingPriority,ke=t.unstable_NormalPriority,Ae=t.unstable_LowPriority,je=t.unstable_IdlePriority,Me=t.log,Ne=t.unstable_setDisableYieldValue,Pe=null,Fe=null;function Ie(e){if(typeof Me==`function`&&Ne(e),Fe&&typeof Fe.setStrictMode==`function`)try{Fe.setStrictMode(Pe,e)}catch{}}var Le=Math.clz32?Math.clz32:Be,Re=Math.log,ze=Math.LN2;function Be(e){return e>>>=0,e===0?32:31-(Re(e)/ze|0)|0}var Ve=256,He=262144,Ue=4194304;function We(e){var t=e&42;if(t!==0)return t;switch(e&-e){case 1:return 1;case 2:return 2;case 4:return 4;case 8:return 8;case 16:return 16;case 32:return 32;case 64:return 64;case 128:return 128;case 256:case 512:case 1024:case 2048:case 4096:case 8192:case 16384:case 32768:case 65536:case 131072:return e&261888;case 262144:case 524288:case 1048576:case 2097152:return e&3932160;case 4194304:case 8388608:case 16777216:case 33554432:return e&62914560;case 67108864:return 67108864;case 134217728:return 134217728;case 268435456:return 268435456;case 536870912:return 536870912;case 1073741824:return 0;default:return e}}function Ge(e,t,n){var r=e.pendingLanes;if(r===0)return 0;var i=0,a=e.suspendedLanes,o=e.pingedLanes;e=e.warmLanes;var s=r&134217727;return s===0?(s=r&~a,s===0?o===0?n||(n=r&~e,n!==0&&(i=We(n))):i=We(o):i=We(s)):(r=s&~a,r===0?(o&=s,o===0?n||(n=s&~e,n!==0&&(i=We(n))):i=We(o)):i=We(r)),i===0?0:t!==0&&t!==i&&(t&a)===0&&(a=i&-i,n=t&-t,a>=n||a===32&&n&4194048)?t:i}function Ke(e,t){return(e.pendingLanes&~(e.suspendedLanes&~e.pingedLanes)&t)===0}function qe(e,t){switch(e){case 1:case 2:case 4:case 8:case 64:return t+250;case 16:case 32:case 128:case 256:case 512:case 1024:case 2048:case 4096:case 8192:case 16384:case 32768:case 65536:case 131072:case 262144:case 524288:case 1048576:case 2097152:return t+5e3;case 4194304:case 8388608:case 16777216:case 33554432:return-1;case 67108864:case 134217728:case 268435456:case 536870912:case 1073741824:return-1;default:return-1}}function Je(){var e=Ue;return Ue<<=1,!(Ue&62914560)&&(Ue=4194304),e}function Ye(e){for(var t=[],n=0;31>n;n++)t.push(e);return t}function Xe(e,t){e.pendingLanes|=t,t!==268435456&&(e.suspendedLanes=0,e.pingedLanes=0,e.warmLanes=0)}function Ze(e,t,n,r,i,a){var o=e.pendingLanes;e.pendingLanes=n,e.suspendedLanes=0,e.pingedLanes=0,e.warmLanes=0,e.expiredLanes&=n,e.entangledLanes&=n,e.errorRecoveryDisabledLanes&=n,e.shellSuspendCounter=0;var s=e.entanglements,c=e.expirationTimes,l=e.hiddenUpdates;for(n=o&~n;0<n;){var u=31-Le(n),d=1<<u;s[u]=0,c[u]=-1;var f=l[u];if(f!==null)for(l[u]=null,u=0;u<f.length;u++){var p=f[u];p!==null&&(p.lane&=-536870913)}n&=~d}r!==0&&Qe(e,r,0),a!==0&&i===0&&e.tag!==0&&(e.suspendedLanes|=a&~(o&~t))}function Qe(e,t,n){e.pendingLanes|=t,e.suspendedLanes&=~t;var r=31-Le(t);e.entangledLanes|=t,e.entanglements[r]=e.entanglements[r]|1073741824|n&261930}function $e(e,t){var n=e.entangledLanes|=t;for(e=e.entanglements;n;){var r=31-Le(n),i=1<<r;i&t|e[r]&t&&(e[r]|=t),n&=~i}}function et(e,t){var n=t&-t;return n=n&42?1:z(n),(n&(e.suspendedLanes|t))===0?n:0}function z(e){switch(e){case 2:e=1;break;case 8:e=4;break;case 32:e=16;break;case 256:case 512:case 1024:case 2048:case 4096:case 8192:case 16384:case 32768:case 65536:case 131072:case 262144:case 524288:case 1048576:case 2097152:case 4194304:case 8388608:case 16777216:case 33554432:e=128;break;case 268435456:e=134217728;break;default:e=0}return e}function tt(e){return e&=-e,2<e?8<e?e&134217727?32:268435456:8:2}function nt(){var e=F.p;return e===0?(e=window.event,e===void 0?32:mp(e.type)):e}function rt(e,t){var n=F.p;try{return F.p=e,t()}finally{F.p=n}}var it=Math.random().toString(36).slice(2),at=`__reactFiber$`+it,ot=`__reactProps$`+it,st=`__reactContainer$`+it,ct=`__reactEvents$`+it,lt=`__reactListeners$`+it,ut=`__reactHandles$`+it,dt=`__reactResources$`+it,ft=`__reactMarker$`+it;function pt(e){delete e[at],delete e[ot],delete e[ct],delete e[lt],delete e[ut]}function mt(e){var t=e[at];if(t)return t;for(var n=e.parentNode;n;){if(t=n[st]||n[at]){if(n=t.alternate,t.child!==null||n!==null&&n.child!==null)for(e=df(e);e!==null;){if(n=e[at])return n;e=df(e)}return t}e=n,n=e.parentNode}return null}function ht(e){if(e=e[at]||e[st]){var t=e.tag;if(t===5||t===6||t===13||t===31||t===26||t===27||t===3)return e}return null}function gt(e){var t=e.tag;if(t===5||t===26||t===27||t===6)return e.stateNode;throw Error(i(33))}function _t(e){var t=e[dt];return t||=e[dt]={hoistableStyles:new Map,hoistableScripts:new Map},t}function vt(e){e[ft]=!0}var yt=new Set,bt={};function xt(e,t){St(e,t),St(e+`Capture`,t)}function St(e,t){for(bt[e]=t,e=0;e<t.length;e++)yt.add(t[e])}var Ct=RegExp(`^[:A-Z_a-z\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u02FF\\u0370-\\u037D\\u037F-\\u1FFF\\u200C-\\u200D\\u2070-\\u218F\\u2C00-\\u2FEF\\u3001-\\uD7FF\\uF900-\\uFDCF\\uFDF0-\\uFFFD][:A-Z_a-z\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u02FF\\u0370-\\u037D\\u037F-\\u1FFF\\u200C-\\u200D\\u2070-\\u218F\\u2C00-\\u2FEF\\u3001-\\uD7FF\\uF900-\\uFDCF\\uFDF0-\\uFFFD\\-.0-9\\u00B7\\u0300-\\u036F\\u203F-\\u2040]*$`),wt={},Tt={};function Et(e){return be.call(Tt,e)?!0:be.call(wt,e)?!1:Ct.test(e)?Tt[e]=!0:(wt[e]=!0,!1)}function Dt(e,t,n){if(Et(t))if(n===null)e.removeAttribute(t);else{switch(typeof n){case`undefined`:case`function`:case`symbol`:e.removeAttribute(t);return;case`boolean`:var r=t.toLowerCase().slice(0,5);if(r!==`data-`&&r!==`aria-`){e.removeAttribute(t);return}}e.setAttribute(t,``+n)}}function Ot(e,t,n){if(n===null)e.removeAttribute(t);else{switch(typeof n){case`undefined`:case`function`:case`symbol`:case`boolean`:e.removeAttribute(t);return}e.setAttribute(t,``+n)}}function kt(e,t,n,r){if(r===null)e.removeAttribute(n);else{switch(typeof r){case`undefined`:case`function`:case`symbol`:case`boolean`:e.removeAttribute(n);return}e.setAttributeNS(t,n,``+r)}}function At(e){switch(typeof e){case`bigint`:case`boolean`:case`number`:case`string`:case`undefined`:return e;case`object`:return e;default:return``}}function jt(e){var t=e.type;return(e=e.nodeName)&&e.toLowerCase()===`input`&&(t===`checkbox`||t===`radio`)}function Mt(e,t,n){var r=Object.getOwnPropertyDescriptor(e.constructor.prototype,t);if(!e.hasOwnProperty(t)&&r!==void 0&&typeof r.get==`function`&&typeof r.set==`function`){var i=r.get,a=r.set;return Object.defineProperty(e,t,{configurable:!0,get:function(){return i.call(this)},set:function(e){n=``+e,a.call(this,e)}}),Object.defineProperty(e,t,{enumerable:r.enumerable}),{getValue:function(){return n},setValue:function(e){n=``+e},stopTracking:function(){e._valueTracker=null,delete e[t]}}}}function Nt(e){if(!e._valueTracker){var t=jt(e)?`checked`:`value`;e._valueTracker=Mt(e,t,``+e[t])}}function Pt(e){if(!e)return!1;var t=e._valueTracker;if(!t)return!0;var n=t.getValue(),r=``;return e&&(r=jt(e)?e.checked?`true`:`false`:e.value),e=r,e===n?!1:(t.setValue(e),!0)}function Ft(e){if(e||=typeof document<`u`?document:void 0,e===void 0)return null;try{return e.activeElement||e.body}catch{return e.body}}var It=/[\n"\\]/g;function Lt(e){return e.replace(It,function(e){return`\\`+e.charCodeAt(0).toString(16)+` `})}function Rt(e,t,n,r,i,a,o,s){e.name=``,o!=null&&typeof o!=`function`&&typeof o!=`symbol`&&typeof o!=`boolean`?e.type=o:e.removeAttribute(`type`),t==null?o!==`submit`&&o!==`reset`||e.removeAttribute(`value`):o===`number`?(t===0&&e.value===``||e.value!=t)&&(e.value=``+At(t)):e.value!==``+At(t)&&(e.value=``+At(t)),t==null?n==null?r!=null&&e.removeAttribute(`value`):Bt(e,o,At(n)):Bt(e,o,At(t)),i==null&&a!=null&&(e.defaultChecked=!!a),i!=null&&(e.checked=i&&typeof i!=`function`&&typeof i!=`symbol`),s!=null&&typeof s!=`function`&&typeof s!=`symbol`&&typeof s!=`boolean`?e.name=``+At(s):e.removeAttribute(`name`)}function zt(e,t,n,r,i,a,o,s){if(a!=null&&typeof a!=`function`&&typeof a!=`symbol`&&typeof a!=`boolean`&&(e.type=a),t!=null||n!=null){if(!(a!==`submit`&&a!==`reset`||t!=null)){Nt(e);return}n=n==null?``:``+At(n),t=t==null?n:``+At(t),s||t===e.value||(e.value=t),e.defaultValue=t}r??=i,r=typeof r!=`function`&&typeof r!=`symbol`&&!!r,e.checked=s?e.checked:!!r,e.defaultChecked=!!r,o!=null&&typeof o!=`function`&&typeof o!=`symbol`&&typeof o!=`boolean`&&(e.name=o),Nt(e)}function Bt(e,t,n){t===`number`&&Ft(e.ownerDocument)===e||e.defaultValue===``+n||(e.defaultValue=``+n)}function Vt(e,t,n,r){if(e=e.options,t){t={};for(var i=0;i<n.length;i++)t[`$`+n[i]]=!0;for(n=0;n<e.length;n++)i=t.hasOwnProperty(`$`+e[n].value),e[n].selected!==i&&(e[n].selected=i),i&&r&&(e[n].defaultSelected=!0)}else{for(n=``+At(n),t=null,i=0;i<e.length;i++){if(e[i].value===n){e[i].selected=!0,r&&(e[i].defaultSelected=!0);return}t!==null||e[i].disabled||(t=e[i])}t!==null&&(t.selected=!0)}}function Ht(e,t,n){if(t!=null&&(t=``+At(t),t!==e.value&&(e.value=t),n==null)){e.defaultValue!==t&&(e.defaultValue=t);return}e.defaultValue=n==null?``:``+At(n)}function Ut(e,t,n,r){if(t==null){if(r!=null){if(n!=null)throw Error(i(92));if(N(r)){if(1<r.length)throw Error(i(93));r=r[0]}n=r}n??=``,t=n}n=At(t),e.defaultValue=n,r=e.textContent,r===n&&r!==``&&r!==null&&(e.value=r),Nt(e)}function Wt(e,t){if(t){var n=e.firstChild;if(n&&n===e.lastChild&&n.nodeType===3){n.nodeValue=t;return}}e.textContent=t}var Gt=new Set(`animationIterationCount aspectRatio borderImageOutset borderImageSlice borderImageWidth boxFlex boxFlexGroup boxOrdinalGroup columnCount columns flex flexGrow flexPositive flexShrink flexNegative flexOrder gridArea gridRow gridRowEnd gridRowSpan gridRowStart gridColumn gridColumnEnd gridColumnSpan gridColumnStart fontWeight lineClamp lineHeight opacity order orphans scale tabSize widows zIndex zoom fillOpacity floodOpacity stopOpacity strokeDasharray strokeDashoffset strokeMiterlimit strokeOpacity strokeWidth MozAnimationIterationCount MozBoxFlex MozBoxFlexGroup MozLineClamp msAnimationIterationCount msFlex msZoom msFlexGrow msFlexNegative msFlexOrder msFlexPositive msFlexShrink msGridColumn msGridColumnSpan msGridRow msGridRowSpan WebkitAnimationIterationCount WebkitBoxFlex WebKitBoxFlexGroup WebkitBoxOrdinalGroup WebkitColumnCount WebkitColumns WebkitFlex WebkitFlexGrow WebkitFlexPositive WebkitFlexShrink WebkitLineClamp`.split(` `));function Kt(e,t,n){var r=t.indexOf(`--`)===0;n==null||typeof n==`boolean`||n===``?r?e.setProperty(t,``):t===`float`?e.cssFloat=``:e[t]=``:r?e.setProperty(t,n):typeof n!=`number`||n===0||Gt.has(t)?t===`float`?e.cssFloat=n:e[t]=(``+n).trim():e[t]=n+`px`}function qt(e,t,n){if(t!=null&&typeof t!=`object`)throw Error(i(62));if(e=e.style,n!=null){for(var r in n)!n.hasOwnProperty(r)||t!=null&&t.hasOwnProperty(r)||(r.indexOf(`--`)===0?e.setProperty(r,``):r===`float`?e.cssFloat=``:e[r]=``);for(var a in t)r=t[a],t.hasOwnProperty(a)&&n[a]!==r&&Kt(e,a,r)}else for(var o in t)t.hasOwnProperty(o)&&Kt(e,o,t[o])}function Jt(e){if(e.indexOf(`-`)===-1)return!1;switch(e){case`annotation-xml`:case`color-profile`:case`font-face`:case`font-face-src`:case`font-face-uri`:case`font-face-format`:case`font-face-name`:case`missing-glyph`:return!1;default:return!0}}var Yt=new Map([[`acceptCharset`,`accept-charset`],[`htmlFor`,`for`],[`httpEquiv`,`http-equiv`],[`crossOrigin`,`crossorigin`],[`accentHeight`,`accent-height`],[`alignmentBaseline`,`alignment-baseline`],[`arabicForm`,`arabic-form`],[`baselineShift`,`baseline-shift`],[`capHeight`,`cap-height`],[`clipPath`,`clip-path`],[`clipRule`,`clip-rule`],[`colorInterpolation`,`color-interpolation`],[`colorInterpolationFilters`,`color-interpolation-filters`],[`colorProfile`,`color-profile`],[`colorRendering`,`color-rendering`],[`dominantBaseline`,`dominant-baseline`],[`enableBackground`,`enable-background`],[`fillOpacity`,`fill-opacity`],[`fillRule`,`fill-rule`],[`floodColor`,`flood-color`],[`floodOpacity`,`flood-opacity`],[`fontFamily`,`font-family`],[`fontSize`,`font-size`],[`fontSizeAdjust`,`font-size-adjust`],[`fontStretch`,`font-stretch`],[`fontStyle`,`font-style`],[`fontVariant`,`font-variant`],[`fontWeight`,`font-weight`],[`glyphName`,`glyph-name`],[`glyphOrientationHorizontal`,`glyph-orientation-horizontal`],[`glyphOrientationVertical`,`glyph-orientation-vertical`],[`horizAdvX`,`horiz-adv-x`],[`horizOriginX`,`horiz-origin-x`],[`imageRendering`,`image-rendering`],[`letterSpacing`,`letter-spacing`],[`lightingColor`,`lighting-color`],[`markerEnd`,`marker-end`],[`markerMid`,`marker-mid`],[`markerStart`,`marker-start`],[`overlinePosition`,`overline-position`],[`overlineThickness`,`overline-thickness`],[`paintOrder`,`paint-order`],[`panose-1`,`panose-1`],[`pointerEvents`,`pointer-events`],[`renderingIntent`,`rendering-intent`],[`shapeRendering`,`shape-rendering`],[`stopColor`,`stop-color`],[`stopOpacity`,`stop-opacity`],[`strikethroughPosition`,`strikethrough-position`],[`strikethroughThickness`,`strikethrough-thickness`],[`strokeDasharray`,`stroke-dasharray`],[`strokeDashoffset`,`stroke-dashoffset`],[`strokeLinecap`,`stroke-linecap`],[`strokeLinejoin`,`stroke-linejoin`],[`strokeMiterlimit`,`stroke-miterlimit`],[`strokeOpacity`,`stroke-opacity`],[`strokeWidth`,`stroke-width`],[`textAnchor`,`text-anchor`],[`textDecoration`,`text-decoration`],[`textRendering`,`text-rendering`],[`transformOrigin`,`transform-origin`],[`underlinePosition`,`underline-position`],[`underlineThickness`,`underline-thickness`],[`unicodeBidi`,`unicode-bidi`],[`unicodeRange`,`unicode-range`],[`unitsPerEm`,`units-per-em`],[`vAlphabetic`,`v-alphabetic`],[`vHanging`,`v-hanging`],[`vIdeographic`,`v-ideographic`],[`vMathematical`,`v-mathematical`],[`vectorEffect`,`vector-effect`],[`vertAdvY`,`vert-adv-y`],[`vertOriginX`,`vert-origin-x`],[`vertOriginY`,`vert-origin-y`],[`wordSpacing`,`word-spacing`],[`writingMode`,`writing-mode`],[`xmlnsXlink`,`xmlns:xlink`],[`xHeight`,`x-height`]]),Xt=/^[\u0000-\u001F ]*j[\r\n\t]*a[\r\n\t]*v[\r\n\t]*a[\r\n\t]*s[\r\n\t]*c[\r\n\t]*r[\r\n\t]*i[\r\n\t]*p[\r\n\t]*t[\r\n\t]*:/i;function Zt(e){return Xt.test(``+e)?`javascript:throw new Error('React has blocked a javascript: URL as a security precaution.')`:e}function Qt(){}var $t=null;function en(e){return e=e.target||e.srcElement||window,e.correspondingUseElement&&(e=e.correspondingUseElement),e.nodeType===3?e.parentNode:e}var tn=null,nn=null;function rn(e){var t=ht(e);if(t&&(e=t.stateNode)){var n=e[ot]||null;a:switch(e=t.stateNode,t.type){case`input`:if(Rt(e,n.value,n.defaultValue,n.defaultValue,n.checked,n.defaultChecked,n.type,n.name),t=n.name,n.type===`radio`&&t!=null){for(n=e;n.parentNode;)n=n.parentNode;for(n=n.querySelectorAll(`input[name="`+Lt(``+t)+`"][type="radio"]`),t=0;t<n.length;t++){var r=n[t];if(r!==e&&r.form===e.form){var a=r[ot]||null;if(!a)throw Error(i(90));Rt(r,a.value,a.defaultValue,a.defaultValue,a.checked,a.defaultChecked,a.type,a.name)}}for(t=0;t<n.length;t++)r=n[t],r.form===e.form&&Pt(r)}break a;case`textarea`:Ht(e,n.value,n.defaultValue);break a;case`select`:t=n.value,t!=null&&Vt(e,!!n.multiple,t,!1)}}}var an=!1;function on(e,t,n){if(an)return e(t,n);an=!0;try{return e(t)}finally{if(an=!1,(tn!==null||nn!==null)&&(bu(),tn&&(t=tn,e=nn,nn=tn=null,rn(t),e)))for(t=0;t<e.length;t++)rn(e[t])}}function sn(e,t){var n=e.stateNode;if(n===null)return null;var r=n[ot]||null;if(r===null)return null;n=r[t];a:switch(t){case`onClick`:case`onClickCapture`:case`onDoubleClick`:case`onDoubleClickCapture`:case`onMouseDown`:case`onMouseDownCapture`:case`onMouseMove`:case`onMouseMoveCapture`:case`onMouseUp`:case`onMouseUpCapture`:case`onMouseEnter`:(r=!r.disabled)||(e=e.type,r=!(e===`button`||e===`input`||e===`select`||e===`textarea`)),e=!r;break a;default:e=!1}if(e)return null;if(n&&typeof n!=`function`)throw Error(i(231,t,typeof n));return n}var cn=!(typeof window>`u`||window.document===void 0||window.document.createElement===void 0),ln=!1;if(cn)try{var un={};Object.defineProperty(un,"passive",{get:function(){ln=!0}}),window.addEventListener(`test`,un,un),window.removeEventListener(`test`,un,un)}catch{ln=!1}var dn=null,fn=null,pn=null;function mn(){if(pn)return pn;var e,t=fn,n=t.length,r,i=`value`in dn?dn.value:dn.textContent,a=i.length;for(e=0;e<n&&t[e]===i[e];e++);var o=n-e;for(r=1;r<=o&&t[n-r]===i[a-r];r++);return pn=i.slice(e,1<r?1-r:void 0)}function hn(e){var t=e.keyCode;return`charCode`in e?(e=e.charCode,e===0&&t===13&&(e=13)):e=t,e===10&&(e=13),32<=e||e===13?e:0}function gn(){return!0}function _n(){return!1}function vn(e){function t(t,n,r,i,a){for(var o in this._reactName=t,this._targetInst=r,this.type=n,this.nativeEvent=i,this.target=a,this.currentTarget=null,e)e.hasOwnProperty(o)&&(t=e[o],this[o]=t?t(i):i[o]);return this.isDefaultPrevented=(i.defaultPrevented==null?!1===i.returnValue:i.defaultPrevented)?gn:_n,this.isPropagationStopped=_n,this}return h(t.prototype,{preventDefault:function(){this.defaultPrevented=!0;var e=this.nativeEvent;e&&(e.preventDefault?e.preventDefault():typeof e.returnValue!=`unknown`&&(e.returnValue=!1),this.isDefaultPrevented=gn)},stopPropagation:function(){var e=this.nativeEvent;e&&(e.stopPropagation?e.stopPropagation():typeof e.cancelBubble!=`unknown`&&(e.cancelBubble=!0),this.isPropagationStopped=gn)},persist:function(){},isPersistent:gn}),t}var yn={eventPhase:0,bubbles:0,cancelable:0,timeStamp:function(e){return e.timeStamp||Date.now()},defaultPrevented:0,isTrusted:0},bn=vn(yn),xn=h({},yn,{view:0,detail:0}),Sn=vn(xn),Cn,wn,Tn,En=h({},xn,{screenX:0,screenY:0,clientX:0,clientY:0,pageX:0,pageY:0,ctrlKey:0,shiftKey:0,altKey:0,metaKey:0,getModifierState:Ln,button:0,buttons:0,relatedTarget:function(e){return e.relatedTarget===void 0?e.fromElement===e.srcElement?e.toElement:e.fromElement:e.relatedTarget},movementX:function(e){return`movementX`in e?e.movementX:(e!==Tn&&(Tn&&e.type===`mousemove`?(Cn=e.screenX-Tn.screenX,wn=e.screenY-Tn.screenY):wn=Cn=0,Tn=e),Cn)},movementY:function(e){return`movementY`in e?e.movementY:wn}}),Dn=vn(En),On=vn(h({},En,{dataTransfer:0})),kn=vn(h({},xn,{relatedTarget:0})),An=vn(h({},yn,{animationName:0,elapsedTime:0,pseudoElement:0})),jn=vn(h({},yn,{clipboardData:function(e){return`clipboardData`in e?e.clipboardData:window.clipboardData}})),Mn=vn(h({},yn,{data:0})),Nn={Esc:`Escape`,Spacebar:` `,Left:`ArrowLeft`,Up:`ArrowUp`,Right:`ArrowRight`,Down:`ArrowDown`,Del:`Delete`,Win:`OS`,Menu:`ContextMenu`,Apps:`ContextMenu`,Scroll:`ScrollLock`,MozPrintableKey:`Unidentified`},Pn={8:`Backspace`,9:`Tab`,12:`Clear`,13:`Enter`,16:`Shift`,17:`Control`,18:`Alt`,19:`Pause`,20:`CapsLock`,27:`Escape`,32:` `,33:`PageUp`,34:`PageDown`,35:`End`,36:`Home`,37:`ArrowLeft`,38:`ArrowUp`,39:`ArrowRight`,40:`ArrowDown`,45:`Insert`,46:`Delete`,112:`F1`,113:`F2`,114:`F3`,115:`F4`,116:`F5`,117:`F6`,118:`F7`,119:`F8`,120:`F9`,121:`F10`,122:`F11`,123:`F12`,144:`NumLock`,145:`ScrollLock`,224:`Meta`},Fn={Alt:`altKey`,Control:`ctrlKey`,Meta:`metaKey`,Shift:`shiftKey`};function In(e){var t=this.nativeEvent;return t.getModifierState?t.getModifierState(e):(e=Fn[e])?!!t[e]:!1}function Ln(){return In}var Rn=vn(h({},xn,{key:function(e){if(e.key){var t=Nn[e.key]||e.key;if(t!==`Unidentified`)return t}return e.type===`keypress`?(e=hn(e),e===13?`Enter`:String.fromCharCode(e)):e.type===`keydown`||e.type===`keyup`?Pn[e.keyCode]||`Unidentified`:``},code:0,location:0,ctrlKey:0,shiftKey:0,altKey:0,metaKey:0,repeat:0,locale:0,getModifierState:Ln,charCode:function(e){return e.type===`keypress`?hn(e):0},keyCode:function(e){return e.type===`keydown`||e.type===`keyup`?e.keyCode:0},which:function(e){return e.type===`keypress`?hn(e):e.type===`keydown`||e.type===`keyup`?e.keyCode:0}})),zn=vn(h({},En,{pointerId:0,width:0,height:0,pressure:0,tangentialPressure:0,tiltX:0,tiltY:0,twist:0,pointerType:0,isPrimary:0})),Bn=vn(h({},xn,{touches:0,targetTouches:0,changedTouches:0,altKey:0,metaKey:0,ctrlKey:0,shiftKey:0,getModifierState:Ln})),Vn=vn(h({},yn,{propertyName:0,elapsedTime:0,pseudoElement:0})),Hn=vn(h({},En,{deltaX:function(e){return`deltaX`in e?e.deltaX:`wheelDeltaX`in e?-e.wheelDeltaX:0},deltaY:function(e){return`deltaY`in e?e.deltaY:`wheelDeltaY`in e?-e.wheelDeltaY:`wheelDelta`in e?-e.wheelDelta:0},deltaZ:0,deltaMode:0})),Un=vn(h({},yn,{newState:0,oldState:0})),Wn=[9,13,27,32],Gn=cn&&`CompositionEvent`in window,Kn=null;cn&&`documentMode`in document&&(Kn=document.documentMode);var qn=cn&&`TextEvent`in window&&!Kn,Jn=cn&&(!Gn||Kn&&8<Kn&&11>=Kn),Yn=` `,Xn=!1;function Zn(e,t){switch(e){case`keyup`:return Wn.indexOf(t.keyCode)!==-1;case`keydown`:return t.keyCode!==229;case`keypress`:case`mousedown`:case`focusout`:return!0;default:return!1}}function Qn(e){return e=e.detail,typeof e==`object`&&`data`in e?e.data:null}var $n=!1;function er(e,t){switch(e){case`compositionend`:return Qn(t);case`keypress`:return t.which===32?(Xn=!0,Yn):null;case`textInput`:return e=t.data,e===Yn&&Xn?null:e;default:return null}}function tr(e,t){if($n)return e===`compositionend`||!Gn&&Zn(e,t)?(e=mn(),pn=fn=dn=null,$n=!1,e):null;switch(e){case`paste`:return null;case`keypress`:if(!(t.ctrlKey||t.altKey||t.metaKey)||t.ctrlKey&&t.altKey){if(t.char&&1<t.char.length)return t.char;if(t.which)return String.fromCharCode(t.which)}return null;case`compositionend`:return Jn&&t.locale!==`ko`?null:t.data;default:return null}}var nr={color:!0,date:!0,datetime:!0,"datetime-local":!0,email:!0,month:!0,number:!0,password:!0,range:!0,search:!0,tel:!0,text:!0,time:!0,url:!0,week:!0};function rr(e){var t=e&&e.nodeName&&e.nodeName.toLowerCase();return t===`input`?!!nr[e.type]:t===`textarea`}function ir(e,t,n,r){tn?nn?nn.push(r):nn=[r]:tn=r,t=Ed(t,`onChange`),0<t.length&&(n=new bn(`onChange`,`change`,null,n,r),e.push({event:n,listeners:t}))}var ar=null,or=null;function sr(e){yd(e,0)}function cr(e){if(Pt(gt(e)))return e}function lr(e,t){if(e===`change`)return t}var ur=!1;if(cn){var dr;if(cn){var fr=`oninput`in document;if(!fr){var pr=document.createElement(`div`);pr.setAttribute(`oninput`,`return;`),fr=typeof pr.oninput==`function`}dr=fr}else dr=!1;ur=dr&&(!document.documentMode||9<document.documentMode)}function mr(){ar&&(ar.detachEvent(`onpropertychange`,hr),or=ar=null)}function hr(e){if(e.propertyName===`value`&&cr(or)){var t=[];ir(t,or,e,en(e)),on(sr,t)}}function gr(e,t,n){e===`focusin`?(mr(),ar=t,or=n,ar.attachEvent(`onpropertychange`,hr)):e===`focusout`&&mr()}function _r(e){if(e===`selectionchange`||e===`keyup`||e===`keydown`)return cr(or)}function vr(e,t){if(e===`click`)return cr(t)}function yr(e,t){if(e===`input`||e===`change`)return cr(t)}function br(e,t){return e===t&&(e!==0||1/e==1/t)||e!==e&&t!==t}var xr=typeof Object.is==`function`?Object.is:br;function Sr(e,t){if(xr(e,t))return!0;if(typeof e!=`object`||!e||typeof t!=`object`||!t)return!1;var n=Object.keys(e),r=Object.keys(t);if(n.length!==r.length)return!1;for(r=0;r<n.length;r++){var i=n[r];if(!be.call(t,i)||!xr(e[i],t[i]))return!1}return!0}function Cr(e){for(;e&&e.firstChild;)e=e.firstChild;return e}function wr(e,t){var n=Cr(e);e=0;for(var r;n;){if(n.nodeType===3){if(r=e+n.textContent.length,e<=t&&r>=t)return{node:n,offset:t-e};e=r}a:{for(;n;){if(n.nextSibling){n=n.nextSibling;break a}n=n.parentNode}n=void 0}n=Cr(n)}}function Tr(e,t){return e&&t?e===t?!0:e&&e.nodeType===3?!1:t&&t.nodeType===3?Tr(e,t.parentNode):`contains`in e?e.contains(t):e.compareDocumentPosition?!!(e.compareDocumentPosition(t)&16):!1:!1}function Er(e){e=e!=null&&e.ownerDocument!=null&&e.ownerDocument.defaultView!=null?e.ownerDocument.defaultView:window;for(var t=Ft(e.document);t instanceof e.HTMLIFrameElement;){try{var n=typeof t.contentWindow.location.href==`string`}catch{n=!1}if(n)e=t.contentWindow;else break;t=Ft(e.document)}return t}function Dr(e){var t=e&&e.nodeName&&e.nodeName.toLowerCase();return t&&(t===`input`&&(e.type===`text`||e.type===`search`||e.type===`tel`||e.type===`url`||e.type===`password`)||t===`textarea`||e.contentEditable===`true`)}var Or=cn&&`documentMode`in document&&11>=document.documentMode,kr=null,Ar=null,jr=null,Mr=!1;function Nr(e,t,n){var r=n.window===n?n.document:n.nodeType===9?n:n.ownerDocument;Mr||kr==null||kr!==Ft(r)||(r=kr,`selectionStart`in r&&Dr(r)?r={start:r.selectionStart,end:r.selectionEnd}:(r=(r.ownerDocument&&r.ownerDocument.defaultView||window).getSelection(),r={anchorNode:r.anchorNode,anchorOffset:r.anchorOffset,focusNode:r.focusNode,focusOffset:r.focusOffset}),jr&&Sr(jr,r)||(jr=r,r=Ed(Ar,`onSelect`),0<r.length&&(t=new bn(`onSelect`,`select`,null,t,n),e.push({event:t,listeners:r}),t.target=kr)))}function Pr(e,t){var n={};return n[e.toLowerCase()]=t.toLowerCase(),n[`Webkit`+e]=`webkit`+t,n[`Moz`+e]=`moz`+t,n}var Fr={animationend:Pr(`Animation`,`AnimationEnd`),animationiteration:Pr(`Animation`,`AnimationIteration`),animationstart:Pr(`Animation`,`AnimationStart`),transitionrun:Pr(`Transition`,`TransitionRun`),transitionstart:Pr(`Transition`,`TransitionStart`),transitioncancel:Pr(`Transition`,`TransitionCancel`),transitionend:Pr(`Transition`,`TransitionEnd`)},Ir={},Lr={};cn&&(Lr=document.createElement(`div`).style,`AnimationEvent`in window||(delete Fr.animationend.animation,delete Fr.animationiteration.animation,delete Fr.animationstart.animation),`TransitionEvent`in window||delete Fr.transitionend.transition);function Rr(e){if(Ir[e])return Ir[e];if(!Fr[e])return e;var t=Fr[e],n;for(n in t)if(t.hasOwnProperty(n)&&n in Lr)return Ir[e]=t[n];return e}var zr=Rr(`animationend`),Br=Rr(`animationiteration`),Vr=Rr(`animationstart`),Hr=Rr(`transitionrun`),Ur=Rr(`transitionstart`),Wr=Rr(`transitioncancel`),Gr=Rr(`transitionend`),Kr=new Map,qr=`abort auxClick beforeToggle cancel canPlay canPlayThrough click close contextMenu copy cut drag dragEnd dragEnter dragExit dragLeave dragOver dragStart drop durationChange emptied encrypted ended error gotPointerCapture input invalid keyDown keyPress keyUp load loadedData loadedMetadata loadStart lostPointerCapture mouseDown mouseMove mouseOut mouseOver mouseUp paste pause play playing pointerCancel pointerDown pointerMove pointerOut pointerOver pointerUp progress rateChange reset resize seeked seeking stalled submit suspend timeUpdate touchCancel touchEnd touchStart volumeChange scroll toggle touchMove waiting wheel`.split(` `);qr.push(`scrollEnd`);function Jr(e,t){Kr.set(e,t),xt(t,[e])}var Yr=typeof reportError==`function`?reportError:function(e){if(typeof window==`object`&&typeof window.ErrorEvent==`function`){var t=new window.ErrorEvent(`error`,{bubbles:!0,cancelable:!0,message:typeof e==`object`&&e&&typeof e.message==`string`?String(e.message):String(e),error:e});if(!window.dispatchEvent(t))return}else if(typeof process==`object`&&typeof process.emit==`function`){process.emit(`uncaughtException`,e);return}console.error(e)},Xr=[],Zr=0,Qr=0;function $r(){for(var e=Zr,t=Qr=Zr=0;t<e;){var n=Xr[t];Xr[t++]=null;var r=Xr[t];Xr[t++]=null;var i=Xr[t];Xr[t++]=null;var a=Xr[t];if(Xr[t++]=null,r!==null&&i!==null){var o=r.pending;o===null?i.next=i:(i.next=o.next,o.next=i),r.pending=i}a!==0&&ri(n,i,a)}}function ei(e,t,n,r){Xr[Zr++]=e,Xr[Zr++]=t,Xr[Zr++]=n,Xr[Zr++]=r,Qr|=r,e.lanes|=r,e=e.alternate,e!==null&&(e.lanes|=r)}function ti(e,t,n,r){return ei(e,t,n,r),ii(e)}function ni(e,t){return ei(e,null,null,t),ii(e)}function ri(e,t,n){e.lanes|=n;var r=e.alternate;r!==null&&(r.lanes|=n);for(var i=!1,a=e.return;a!==null;)a.childLanes|=n,r=a.alternate,r!==null&&(r.childLanes|=n),a.tag===22&&(e=a.stateNode,e===null||e._visibility&1||(i=!0)),e=a,a=a.return;return e.tag===3?(a=e.stateNode,i&&t!==null&&(i=31-Le(n),e=a.hiddenUpdates,r=e[i],r===null?e[i]=[t]:r.push(t),t.lane=n|536870912),a):null}function ii(e){if(50<du)throw du=0,fu=null,Error(i(185));for(var t=e.return;t!==null;)e=t,t=e.return;return e.tag===3?e.stateNode:null}var ai={};function oi(e,t,n,r){this.tag=e,this.key=n,this.sibling=this.child=this.return=this.stateNode=this.type=this.elementType=null,this.index=0,this.refCleanup=this.ref=null,this.pendingProps=t,this.dependencies=this.memoizedState=this.updateQueue=this.memoizedProps=null,this.mode=r,this.subtreeFlags=this.flags=0,this.deletions=null,this.childLanes=this.lanes=0,this.alternate=null}function si(e,t,n,r){return new oi(e,t,n,r)}function ci(e){return e=e.prototype,!(!e||!e.isReactComponent)}function li(e,t){var n=e.alternate;return n===null?(n=si(e.tag,t,e.key,e.mode),n.elementType=e.elementType,n.type=e.type,n.stateNode=e.stateNode,n.alternate=e,e.alternate=n):(n.pendingProps=t,n.type=e.type,n.flags=0,n.subtreeFlags=0,n.deletions=null),n.flags=e.flags&65011712,n.childLanes=e.childLanes,n.lanes=e.lanes,n.child=e.child,n.memoizedProps=e.memoizedProps,n.memoizedState=e.memoizedState,n.updateQueue=e.updateQueue,t=e.dependencies,n.dependencies=t===null?null:{lanes:t.lanes,firstContext:t.firstContext},n.sibling=e.sibling,n.index=e.index,n.ref=e.ref,n.refCleanup=e.refCleanup,n}function ui(e,t){e.flags&=65011714;var n=e.alternate;return n===null?(e.childLanes=0,e.lanes=t,e.child=null,e.subtreeFlags=0,e.memoizedProps=null,e.memoizedState=null,e.updateQueue=null,e.dependencies=null,e.stateNode=null):(e.childLanes=n.childLanes,e.lanes=n.lanes,e.child=n.child,e.subtreeFlags=0,e.deletions=null,e.memoizedProps=n.memoizedProps,e.memoizedState=n.memoizedState,e.updateQueue=n.updateQueue,e.type=n.type,t=n.dependencies,e.dependencies=t===null?null:{lanes:t.lanes,firstContext:t.firstContext}),e}function di(e,t,n,r,a,o){var s=0;if(r=e,typeof e==`function`)ci(e)&&(s=1);else if(typeof e==`string`)s=Uf(e,n,oe.current)?26:e===`html`||e===`head`||e===`body`?27:5;else a:switch(e){case k:return e=si(31,n,t,a),e.elementType=k,e.lanes=o,e;case y:return fi(n.children,a,o,t);case b:s=8,a|=24;break;case x:return e=si(12,n,t,a|2),e.elementType=x,e.lanes=o,e;case T:return e=si(13,n,t,a),e.elementType=T,e.lanes=o,e;case E:return e=si(19,n,t,a),e.elementType=E,e.lanes=o,e;default:if(typeof e==`object`&&e)switch(e.$$typeof){case C:s=10;break a;case S:s=9;break a;case w:s=11;break a;case D:s=14;break a;case O:s=16,r=null;break a}s=29,n=Error(i(130,e===null?`null`:typeof e,``)),r=null}return t=si(s,n,t,a),t.elementType=e,t.type=r,t.lanes=o,t}function fi(e,t,n,r){return e=si(7,e,r,t),e.lanes=n,e}function pi(e,t,n){return e=si(6,e,null,t),e.lanes=n,e}function mi(e){var t=si(18,null,null,0);return t.stateNode=e,t}function hi(e,t,n){return t=si(4,e.children===null?[]:e.children,e.key,t),t.lanes=n,t.stateNode={containerInfo:e.containerInfo,pendingChildren:null,implementation:e.implementation},t}var gi=new WeakMap;function _i(e,t){if(typeof e==`object`&&e){var n=gi.get(e);return n===void 0?(t={value:e,source:t,stack:ye(t)},gi.set(e,t),t):n}return{value:e,source:t,stack:ye(t)}}var vi=[],yi=0,bi=null,xi=0,Si=[],Ci=0,wi=null,Ti=1,Ei=``;function Di(e,t){vi[yi++]=xi,vi[yi++]=bi,bi=e,xi=t}function Oi(e,t,n){Si[Ci++]=Ti,Si[Ci++]=Ei,Si[Ci++]=wi,wi=e;var r=Ti;e=Ei;var i=32-Le(r)-1;r&=~(1<<i),n+=1;var a=32-Le(t)+i;if(30<a){var o=i-i%5;a=(r&(1<<o)-1).toString(32),r>>=o,i-=o,Ti=1<<32-Le(t)+i|n<<i|r,Ei=a+e}else Ti=1<<a|n<<i|r,Ei=e}function ki(e){e.return!==null&&(Di(e,1),Oi(e,1,0))}function Ai(e){for(;e===bi;)bi=vi[--yi],vi[yi]=null,xi=vi[--yi],vi[yi]=null;for(;e===wi;)wi=Si[--Ci],Si[Ci]=null,Ei=Si[--Ci],Si[Ci]=null,Ti=Si[--Ci],Si[Ci]=null}function ji(e,t){Si[Ci++]=Ti,Si[Ci++]=Ei,Si[Ci++]=wi,Ti=t.id,Ei=t.overflow,wi=e}var Mi=null,B=null,V=!1,Ni=null,Pi=!1,Fi=Error(i(519));function Ii(e){throw Hi(_i(Error(i(418,1<arguments.length&&arguments[1]!==void 0&&arguments[1]?`text`:`HTML`,``)),e)),Fi}function Li(e){var t=e.stateNode,n=e.type,r=e.memoizedProps;switch(t[at]=e,t[ot]=r,n){case`dialog`:Q(`cancel`,t),Q(`close`,t);break;case`iframe`:case`object`:case`embed`:Q(`load`,t);break;case`video`:case`audio`:for(n=0;n<_d.length;n++)Q(_d[n],t);break;case`source`:Q(`error`,t);break;case`img`:case`image`:case`link`:Q(`error`,t),Q(`load`,t);break;case`details`:Q(`toggle`,t);break;case`input`:Q(`invalid`,t),zt(t,r.value,r.defaultValue,r.checked,r.defaultChecked,r.type,r.name,!0);break;case`select`:Q(`invalid`,t);break;case`textarea`:Q(`invalid`,t),Ut(t,r.value,r.defaultValue,r.children)}n=r.children,typeof n!=`string`&&typeof n!=`number`&&typeof n!=`bigint`||t.textContent===``+n||!0===r.suppressHydrationWarning||Md(t.textContent,n)?(r.popover!=null&&(Q(`beforetoggle`,t),Q(`toggle`,t)),r.onScroll!=null&&Q(`scroll`,t),r.onScrollEnd!=null&&Q(`scrollend`,t),r.onClick!=null&&(t.onclick=Qt),t=!0):t=!1,t||Ii(e,!0)}function Ri(e){for(Mi=e.return;Mi;)switch(Mi.tag){case 5:case 31:case 13:Pi=!1;return;case 27:case 3:Pi=!0;return;default:Mi=Mi.return}}function zi(e){if(e!==Mi)return!1;if(!V)return Ri(e),V=!0,!1;var t=e.tag,n;if((n=t!==3&&t!==27)&&((n=t===5)&&(n=e.type,n=!(n!==`form`&&n!==`button`)||Ud(e.type,e.memoizedProps)),n=!n),n&&B&&Ii(e),Ri(e),t===13){if(e=e.memoizedState,e=e===null?null:e.dehydrated,!e)throw Error(i(317));B=uf(e)}else if(t===31){if(e=e.memoizedState,e=e===null?null:e.dehydrated,!e)throw Error(i(317));B=uf(e)}else t===27?(t=B,Zd(e.type)?(e=lf,lf=null,B=e):B=t):B=Mi?cf(e.stateNode.nextSibling):null;return!0}function Bi(){B=Mi=null,V=!1}function Vi(){var e=Ni;return e!==null&&(Zl===null?Zl=e:Zl.push.apply(Zl,e),Ni=null),e}function Hi(e){Ni===null?Ni=[e]:Ni.push(e)}var Ui=ae(null),Wi=null,Gi=null;function Ki(e,t,n){L(Ui,t._currentValue),t._currentValue=n}function qi(e){e._currentValue=Ui.current,I(Ui)}function Ji(e,t,n){for(;e!==null;){var r=e.alternate;if((e.childLanes&t)===t?r!==null&&(r.childLanes&t)!==t&&(r.childLanes|=t):(e.childLanes|=t,r!==null&&(r.childLanes|=t)),e===n)break;e=e.return}}function Yi(e,t,n,r){var a=e.child;for(a!==null&&(a.return=e);a!==null;){var o=a.dependencies;if(o!==null){var s=a.child;o=o.firstContext;a:for(;o!==null;){var c=o;o=a;for(var l=0;l<t.length;l++)if(c.context===t[l]){o.lanes|=n,c=o.alternate,c!==null&&(c.lanes|=n),Ji(o.return,n,e),r||(s=null);break a}o=c.next}}else if(a.tag===18){if(s=a.return,s===null)throw Error(i(341));s.lanes|=n,o=s.alternate,o!==null&&(o.lanes|=n),Ji(s,n,e),s=null}else s=a.child;if(s!==null)s.return=a;else for(s=a;s!==null;){if(s===e){s=null;break}if(a=s.sibling,a!==null){a.return=s.return,s=a;break}s=s.return}a=s}}function Xi(e,t,n,r){e=null;for(var a=t,o=!1;a!==null;){if(!o){if(a.flags&524288)o=!0;else if(a.flags&262144)break}if(a.tag===10){var s=a.alternate;if(s===null)throw Error(i(387));if(s=s.memoizedProps,s!==null){var c=a.type;xr(a.pendingProps.value,s.value)||(e===null?e=[c]:e.push(c))}}else if(a===le.current){if(s=a.alternate,s===null)throw Error(i(387));s.memoizedState.memoizedState!==a.memoizedState.memoizedState&&(e===null?e=[Qf]:e.push(Qf))}a=a.return}e!==null&&Yi(t,e,n,r),t.flags|=262144}function Zi(e){for(e=e.firstContext;e!==null;){if(!xr(e.context._currentValue,e.memoizedValue))return!0;e=e.next}return!1}function Qi(e){Wi=e,Gi=null,e=e.dependencies,e!==null&&(e.firstContext=null)}function $i(e){return ta(Wi,e)}function ea(e,t){return Wi===null&&Qi(e),ta(e,t)}function ta(e,t){var n=t._currentValue;if(t={context:t,memoizedValue:n,next:null},Gi===null){if(e===null)throw Error(i(308));Gi=t,e.dependencies={lanes:0,firstContext:t},e.flags|=524288}else Gi=Gi.next=t;return n}var na=typeof AbortController<`u`?AbortController:function(){var e=[],t=this.signal={aborted:!1,addEventListener:function(t,n){e.push(n)}};this.abort=function(){t.aborted=!0,e.forEach(function(e){return e()})}},ra=t.unstable_scheduleCallback,ia=t.unstable_NormalPriority,aa={$$typeof:C,Consumer:null,Provider:null,_currentValue:null,_currentValue2:null,_threadCount:0};function oa(){return{controller:new na,data:new Map,refCount:0}}function sa(e){e.refCount--,e.refCount===0&&ra(ia,function(){e.controller.abort()})}var ca=null,la=0,ua=0,da=null;function fa(e,t){if(ca===null){var n=ca=[];la=0,ua=dd(),da={status:`pending`,value:void 0,then:function(e){n.push(e)}}}return la++,t.then(pa,pa),t}function pa(){if(--la===0&&ca!==null){da!==null&&(da.status=`fulfilled`);var e=ca;ca=null,ua=0,da=null;for(var t=0;t<e.length;t++)(0,e[t])()}}function ma(e,t){var n=[],r={status:`pending`,value:null,reason:null,then:function(e){n.push(e)}};return e.then(function(){r.status=`fulfilled`,r.value=t;for(var e=0;e<n.length;e++)(0,n[e])(t)},function(e){for(r.status=`rejected`,r.reason=e,e=0;e<n.length;e++)(0,n[e])(void 0)}),r}var ha=P.S;P.S=function(e,t){eu=Te(),typeof t==`object`&&t&&typeof t.then==`function`&&fa(e,t),ha!==null&&ha(e,t)};var ga=ae(null);function _a(){var e=ga.current;return e===null?q.pooledCache:e}function va(e,t){t===null?L(ga,ga.current):L(ga,t.pool)}function ya(){var e=_a();return e===null?null:{parent:aa._currentValue,pool:e}}var ba=Error(i(460)),xa=Error(i(474)),Sa=Error(i(542)),Ca={then:function(){}};function wa(e){return e=e.status,e===`fulfilled`||e===`rejected`}function Ta(e,t,n){switch(n=e[n],n===void 0?e.push(t):n!==t&&(t.then(Qt,Qt),t=n),t.status){case`fulfilled`:return t.value;case`rejected`:throw e=t.reason,ka(e),e;default:if(typeof t.status==`string`)t.then(Qt,Qt);else{if(e=q,e!==null&&100<e.shellSuspendCounter)throw Error(i(482));e=t,e.status=`pending`,e.then(function(e){if(t.status===`pending`){var n=t;n.status=`fulfilled`,n.value=e}},function(e){if(t.status===`pending`){var n=t;n.status=`rejected`,n.reason=e}})}switch(t.status){case`fulfilled`:return t.value;case`rejected`:throw e=t.reason,ka(e),e}throw Da=t,ba}}function Ea(e){try{var t=e._init;return t(e._payload)}catch(e){throw typeof e==`object`&&e&&typeof e.then==`function`?(Da=e,ba):e}}var Da=null;function Oa(){if(Da===null)throw Error(i(459));var e=Da;return Da=null,e}function ka(e){if(e===ba||e===Sa)throw Error(i(483))}var Aa=null,ja=0;function Ma(e){var t=ja;return ja+=1,Aa===null&&(Aa=[]),Ta(Aa,e,t)}function Na(e,t){t=t.props.ref,e.ref=t===void 0?null:t}function Pa(e,t){throw t.$$typeof===g?Error(i(525)):(e=Object.prototype.toString.call(t),Error(i(31,e===`[object Object]`?`object with keys {`+Object.keys(t).join(`, `)+`}`:e)))}function Fa(e){function t(t,n){if(e){var r=t.deletions;r===null?(t.deletions=[n],t.flags|=16):r.push(n)}}function n(n,r){if(!e)return null;for(;r!==null;)t(n,r),r=r.sibling;return null}function r(e){for(var t=new Map;e!==null;)e.key===null?t.set(e.index,e):t.set(e.key,e),e=e.sibling;return t}function a(e,t){return e=li(e,t),e.index=0,e.sibling=null,e}function o(t,n,r){return t.index=r,e?(r=t.alternate,r===null?(t.flags|=67108866,n):(r=r.index,r<n?(t.flags|=67108866,n):r)):(t.flags|=1048576,n)}function s(t){return e&&t.alternate===null&&(t.flags|=67108866),t}function c(e,t,n,r){return t===null||t.tag!==6?(t=pi(n,e.mode,r),t.return=e,t):(t=a(t,n),t.return=e,t)}function l(e,t,n,r){var i=n.type;return i===y?d(e,t,n.props.children,r,n.key):t!==null&&(t.elementType===i||typeof i==`object`&&i&&i.$$typeof===O&&Ea(i)===t.type)?(t=a(t,n.props),Na(t,n),t.return=e,t):(t=di(n.type,n.key,n.props,null,e.mode,r),Na(t,n),t.return=e,t)}function u(e,t,n,r){return t===null||t.tag!==4||t.stateNode.containerInfo!==n.containerInfo||t.stateNode.implementation!==n.implementation?(t=hi(n,e.mode,r),t.return=e,t):(t=a(t,n.children||[]),t.return=e,t)}function d(e,t,n,r,i){return t===null||t.tag!==7?(t=fi(n,e.mode,r,i),t.return=e,t):(t=a(t,n),t.return=e,t)}function f(e,t,n){if(typeof t==`string`&&t!==``||typeof t==`number`||typeof t==`bigint`)return t=pi(``+t,e.mode,n),t.return=e,t;if(typeof t==`object`&&t){switch(t.$$typeof){case _:return n=di(t.type,t.key,t.props,null,e.mode,n),Na(n,t),n.return=e,n;case v:return t=hi(t,e.mode,n),t.return=e,t;case O:return t=Ea(t),f(e,t,n)}if(N(t)||A(t))return t=fi(t,e.mode,n,null),t.return=e,t;if(typeof t.then==`function`)return f(e,Ma(t),n);if(t.$$typeof===C)return f(e,ea(e,t),n);Pa(e,t)}return null}function p(e,t,n,r){var i=t===null?null:t.key;if(typeof n==`string`&&n!==``||typeof n==`number`||typeof n==`bigint`)return i===null?c(e,t,``+n,r):null;if(typeof n==`object`&&n){switch(n.$$typeof){case _:return n.key===i?l(e,t,n,r):null;case v:return n.key===i?u(e,t,n,r):null;case O:return n=Ea(n),p(e,t,n,r)}if(N(n)||A(n))return i===null?d(e,t,n,r,null):null;if(typeof n.then==`function`)return p(e,t,Ma(n),r);if(n.$$typeof===C)return p(e,t,ea(e,n),r);Pa(e,n)}return null}function m(e,t,n,r,i){if(typeof r==`string`&&r!==``||typeof r==`number`||typeof r==`bigint`)return e=e.get(n)||null,c(t,e,``+r,i);if(typeof r==`object`&&r){switch(r.$$typeof){case _:return e=e.get(r.key===null?n:r.key)||null,l(t,e,r,i);case v:return e=e.get(r.key===null?n:r.key)||null,u(t,e,r,i);case O:return r=Ea(r),m(e,t,n,r,i)}if(N(r)||A(r))return e=e.get(n)||null,d(t,e,r,i,null);if(typeof r.then==`function`)return m(e,t,n,Ma(r),i);if(r.$$typeof===C)return m(e,t,n,ea(t,r),i);Pa(t,r)}return null}function h(i,a,s,c){for(var l=null,u=null,d=a,h=a=0,g=null;d!==null&&h<s.length;h++){d.index>h?(g=d,d=null):g=d.sibling;var _=p(i,d,s[h],c);if(_===null){d===null&&(d=g);break}e&&d&&_.alternate===null&&t(i,d),a=o(_,a,h),u===null?l=_:u.sibling=_,u=_,d=g}if(h===s.length)return n(i,d),V&&Di(i,h),l;if(d===null){for(;h<s.length;h++)d=f(i,s[h],c),d!==null&&(a=o(d,a,h),u===null?l=d:u.sibling=d,u=d);return V&&Di(i,h),l}for(d=r(d);h<s.length;h++)g=m(d,i,h,s[h],c),g!==null&&(e&&g.alternate!==null&&d.delete(g.key===null?h:g.key),a=o(g,a,h),u===null?l=g:u.sibling=g,u=g);return e&&d.forEach(function(e){return t(i,e)}),V&&Di(i,h),l}function g(a,s,c,l){if(c==null)throw Error(i(151));for(var u=null,d=null,h=s,g=s=0,_=null,v=c.next();h!==null&&!v.done;g++,v=c.next()){h.index>g?(_=h,h=null):_=h.sibling;var y=p(a,h,v.value,l);if(y===null){h===null&&(h=_);break}e&&h&&y.alternate===null&&t(a,h),s=o(y,s,g),d===null?u=y:d.sibling=y,d=y,h=_}if(v.done)return n(a,h),V&&Di(a,g),u;if(h===null){for(;!v.done;g++,v=c.next())v=f(a,v.value,l),v!==null&&(s=o(v,s,g),d===null?u=v:d.sibling=v,d=v);return V&&Di(a,g),u}for(h=r(h);!v.done;g++,v=c.next())v=m(h,a,g,v.value,l),v!==null&&(e&&v.alternate!==null&&h.delete(v.key===null?g:v.key),s=o(v,s,g),d===null?u=v:d.sibling=v,d=v);return e&&h.forEach(function(e){return t(a,e)}),V&&Di(a,g),u}function b(e,r,o,c){if(typeof o==`object`&&o&&o.type===y&&o.key===null&&(o=o.props.children),typeof o==`object`&&o){switch(o.$$typeof){case _:a:{for(var l=o.key;r!==null;){if(r.key===l){if(l=o.type,l===y){if(r.tag===7){n(e,r.sibling),c=a(r,o.props.children),c.return=e,e=c;break a}}else if(r.elementType===l||typeof l==`object`&&l&&l.$$typeof===O&&Ea(l)===r.type){n(e,r.sibling),c=a(r,o.props),Na(c,o),c.return=e,e=c;break a}n(e,r);break}else t(e,r);r=r.sibling}o.type===y?(c=fi(o.props.children,e.mode,c,o.key),c.return=e,e=c):(c=di(o.type,o.key,o.props,null,e.mode,c),Na(c,o),c.return=e,e=c)}return s(e);case v:a:{for(l=o.key;r!==null;){if(r.key===l)if(r.tag===4&&r.stateNode.containerInfo===o.containerInfo&&r.stateNode.implementation===o.implementation){n(e,r.sibling),c=a(r,o.children||[]),c.return=e,e=c;break a}else{n(e,r);break}else t(e,r);r=r.sibling}c=hi(o,e.mode,c),c.return=e,e=c}return s(e);case O:return o=Ea(o),b(e,r,o,c)}if(N(o))return h(e,r,o,c);if(A(o)){if(l=A(o),typeof l!=`function`)throw Error(i(150));return o=l.call(o),g(e,r,o,c)}if(typeof o.then==`function`)return b(e,r,Ma(o),c);if(o.$$typeof===C)return b(e,r,ea(e,o),c);Pa(e,o)}return typeof o==`string`&&o!==``||typeof o==`number`||typeof o==`bigint`?(o=``+o,r!==null&&r.tag===6?(n(e,r.sibling),c=a(r,o),c.return=e,e=c):(n(e,r),c=pi(o,e.mode,c),c.return=e,e=c),s(e)):n(e,r)}return function(e,t,n,r){try{ja=0;var i=b(e,t,n,r);return Aa=null,i}catch(t){if(t===ba||t===Sa)throw t;var a=si(29,t,null,e.mode);return a.lanes=r,a.return=e,a}}}var Ia=Fa(!0),La=Fa(!1),Ra=!1;function za(e){e.updateQueue={baseState:e.memoizedState,firstBaseUpdate:null,lastBaseUpdate:null,shared:{pending:null,lanes:0,hiddenCallbacks:null},callbacks:null}}function Ba(e,t){e=e.updateQueue,t.updateQueue===e&&(t.updateQueue={baseState:e.baseState,firstBaseUpdate:e.firstBaseUpdate,lastBaseUpdate:e.lastBaseUpdate,shared:e.shared,callbacks:null})}function Va(e){return{lane:e,tag:0,payload:null,callback:null,next:null}}function Ha(e,t,n){var r=e.updateQueue;if(r===null)return null;if(r=r.shared,K&2){var i=r.pending;return i===null?t.next=t:(t.next=i.next,i.next=t),r.pending=t,t=ii(e),ri(e,null,n),t}return ei(e,r,t,n),ii(e)}function Ua(e,t,n){if(t=t.updateQueue,t!==null&&(t=t.shared,n&4194048)){var r=t.lanes;r&=e.pendingLanes,n|=r,t.lanes=n,$e(e,n)}}function Wa(e,t){var n=e.updateQueue,r=e.alternate;if(r!==null&&(r=r.updateQueue,n===r)){var i=null,a=null;if(n=n.firstBaseUpdate,n!==null){do{var o={lane:n.lane,tag:n.tag,payload:n.payload,callback:null,next:null};a===null?i=a=o:a=a.next=o,n=n.next}while(n!==null);a===null?i=a=t:a=a.next=t}else i=a=t;n={baseState:r.baseState,firstBaseUpdate:i,lastBaseUpdate:a,shared:r.shared,callbacks:r.callbacks},e.updateQueue=n;return}e=n.lastBaseUpdate,e===null?n.firstBaseUpdate=t:e.next=t,n.lastBaseUpdate=t}var Ga=!1;function Ka(){if(Ga){var e=da;if(e!==null)throw e}}function qa(e,t,n,r){Ga=!1;var i=e.updateQueue;Ra=!1;var a=i.firstBaseUpdate,o=i.lastBaseUpdate,s=i.shared.pending;if(s!==null){i.shared.pending=null;var c=s,l=c.next;c.next=null,o===null?a=l:o.next=l,o=c;var u=e.alternate;u!==null&&(u=u.updateQueue,s=u.lastBaseUpdate,s!==o&&(s===null?u.firstBaseUpdate=l:s.next=l,u.lastBaseUpdate=c))}if(a!==null){var d=i.baseState;o=0,u=l=c=null,s=a;do{var f=s.lane&-536870913,p=f!==s.lane;if(p?(Y&f)===f:(r&f)===f){f!==0&&f===ua&&(Ga=!0),u!==null&&(u=u.next={lane:0,tag:s.tag,payload:s.payload,callback:null,next:null});a:{var m=e,g=s;f=t;var _=n;switch(g.tag){case 1:if(m=g.payload,typeof m==`function`){d=m.call(_,d,f);break a}d=m;break a;case 3:m.flags=m.flags&-65537|128;case 0:if(m=g.payload,f=typeof m==`function`?m.call(_,d,f):m,f==null)break a;d=h({},d,f);break a;case 2:Ra=!0}}f=s.callback,f!==null&&(e.flags|=64,p&&(e.flags|=8192),p=i.callbacks,p===null?i.callbacks=[f]:p.push(f))}else p={lane:f,tag:s.tag,payload:s.payload,callback:s.callback,next:null},u===null?(l=u=p,c=d):u=u.next=p,o|=f;if(s=s.next,s===null){if(s=i.shared.pending,s===null)break;p=s,s=p.next,p.next=null,i.lastBaseUpdate=p,i.shared.pending=null}}while(1);u===null&&(c=d),i.baseState=c,i.firstBaseUpdate=l,i.lastBaseUpdate=u,a===null&&(i.shared.lanes=0),Gl|=o,e.lanes=o,e.memoizedState=d}}function Ja(e,t){if(typeof e!=`function`)throw Error(i(191,e));e.call(t)}function Ya(e,t){var n=e.callbacks;if(n!==null)for(e.callbacks=null,e=0;e<n.length;e++)Ja(n[e],t)}var Xa=ae(null),Za=ae(0);function Qa(e,t){e=Ul,L(Za,e),L(Xa,t),Ul=e|t.baseLanes}function $a(){L(Za,Ul),L(Xa,Xa.current)}function eo(){Ul=Za.current,I(Xa),I(Za)}var to=ae(null),no=null;function ro(e){var t=e.alternate;L(co,co.current&1),L(to,e),no===null&&(t===null||Xa.current!==null||t.memoizedState!==null)&&(no=e)}function io(e){L(co,co.current),L(to,e),no===null&&(no=e)}function ao(e){e.tag===22?(L(co,co.current),L(to,e),no===null&&(no=e)):oo(e)}function oo(){L(co,co.current),L(to,to.current)}function so(e){I(to),no===e&&(no=null),I(co)}var co=ae(0);function lo(e){for(var t=e;t!==null;){if(t.tag===13){var n=t.memoizedState;if(n!==null&&(n=n.dehydrated,n===null||af(n)||of(n)))return t}else if(t.tag===19&&(t.memoizedProps.revealOrder===`forwards`||t.memoizedProps.revealOrder===`backwards`||t.memoizedProps.revealOrder===`unstable_legacy-backwards`||t.memoizedProps.revealOrder===`together`)){if(t.flags&128)return t}else if(t.child!==null){t.child.return=t,t=t.child;continue}if(t===e)break;for(;t.sibling===null;){if(t.return===null||t.return===e)return null;t=t.return}t.sibling.return=t.return,t=t.sibling}return null}var uo=0,H=null,U=null,fo=null,po=!1,mo=!1,ho=!1,go=0,_o=0,vo=null,yo=0;function bo(){throw Error(i(321))}function xo(e,t){if(t===null)return!1;for(var n=0;n<t.length&&n<e.length;n++)if(!xr(e[n],t[n]))return!1;return!0}function So(e,t,n,r,i,a){return uo=a,H=t,t.memoizedState=null,t.updateQueue=null,t.lanes=0,P.H=e===null||e.memoizedState===null?zs:Bs,ho=!1,a=n(r,i),ho=!1,mo&&(a=wo(t,n,r,i)),Co(e),a}function Co(e){P.H=Rs;var t=U!==null&&U.next!==null;if(uo=0,fo=U=H=null,po=!1,_o=0,vo=null,t)throw Error(i(300));e===null||rc||(e=e.dependencies,e!==null&&Zi(e)&&(rc=!0))}function wo(e,t,n,r){H=e;var a=0;do{if(mo&&(vo=null),_o=0,mo=!1,25<=a)throw Error(i(301));if(a+=1,fo=U=null,e.updateQueue!=null){var o=e.updateQueue;o.lastEffect=null,o.events=null,o.stores=null,o.memoCache!=null&&(o.memoCache.index=0)}P.H=Vs,o=t(n,r)}while(mo);return o}function To(){var e=P.H,t=e.useState()[0];return t=typeof t.then==`function`?Mo(t):t,e=e.useState()[0],(U===null?null:U.memoizedState)!==e&&(H.flags|=1024),t}function Eo(){var e=go!==0;return go=0,e}function Do(e,t,n){t.updateQueue=e.updateQueue,t.flags&=-2053,e.lanes&=~n}function Oo(e){if(po){for(e=e.memoizedState;e!==null;){var t=e.queue;t!==null&&(t.pending=null),e=e.next}po=!1}uo=0,fo=U=H=null,mo=!1,_o=go=0,vo=null}function ko(){var e={memoizedState:null,baseState:null,baseQueue:null,queue:null,next:null};return fo===null?H.memoizedState=fo=e:fo=fo.next=e,fo}function Ao(){if(U===null){var e=H.alternate;e=e===null?null:e.memoizedState}else e=U.next;var t=fo===null?H.memoizedState:fo.next;if(t!==null)fo=t,U=e;else{if(e===null)throw H.alternate===null?Error(i(467)):Error(i(310));U=e,e={memoizedState:U.memoizedState,baseState:U.baseState,baseQueue:U.baseQueue,queue:U.queue,next:null},fo===null?H.memoizedState=fo=e:fo=fo.next=e}return fo}function jo(){return{lastEffect:null,events:null,stores:null,memoCache:null}}function Mo(e){var t=_o;return _o+=1,vo===null&&(vo=[]),e=Ta(vo,e,t),t=H,(fo===null?t.memoizedState:fo.next)===null&&(t=t.alternate,P.H=t===null||t.memoizedState===null?zs:Bs),e}function No(e){if(typeof e==`object`&&e){if(typeof e.then==`function`)return Mo(e);if(e.$$typeof===C)return $i(e)}throw Error(i(438,String(e)))}function Po(e){var t=null,n=H.updateQueue;if(n!==null&&(t=n.memoCache),t==null){var r=H.alternate;r!==null&&(r=r.updateQueue,r!==null&&(r=r.memoCache,r!=null&&(t={data:r.data.map(function(e){return e.slice()}),index:0})))}if(t??={data:[],index:0},n===null&&(n=jo(),H.updateQueue=n),n.memoCache=t,n=t.data[t.index],n===void 0)for(n=t.data[t.index]=Array(e),r=0;r<e;r++)n[r]=ee;return t.index++,n}function Fo(e,t){return typeof t==`function`?t(e):t}function Io(e){return Lo(Ao(),U,e)}function Lo(e,t,n){var r=e.queue;if(r===null)throw Error(i(311));r.lastRenderedReducer=n;var a=e.baseQueue,o=r.pending;if(o!==null){if(a!==null){var s=a.next;a.next=o.next,o.next=s}t.baseQueue=a=o,r.pending=null}if(o=e.baseState,a===null)e.memoizedState=o;else{t=a.next;var c=s=null,l=null,u=t,d=!1;do{var f=u.lane&-536870913;if(f===u.lane?(uo&f)===f:(Y&f)===f){var p=u.revertLane;if(p===0)l!==null&&(l=l.next={lane:0,revertLane:0,gesture:null,action:u.action,hasEagerState:u.hasEagerState,eagerState:u.eagerState,next:null}),f===ua&&(d=!0);else if((uo&p)===p){u=u.next,p===ua&&(d=!0);continue}else f={lane:0,revertLane:u.revertLane,gesture:null,action:u.action,hasEagerState:u.hasEagerState,eagerState:u.eagerState,next:null},l===null?(c=l=f,s=o):l=l.next=f,H.lanes|=p,Gl|=p;f=u.action,ho&&n(o,f),o=u.hasEagerState?u.eagerState:n(o,f)}else p={lane:f,revertLane:u.revertLane,gesture:u.gesture,action:u.action,hasEagerState:u.hasEagerState,eagerState:u.eagerState,next:null},l===null?(c=l=p,s=o):l=l.next=p,H.lanes|=f,Gl|=f;u=u.next}while(u!==null&&u!==t);if(l===null?s=o:l.next=c,!xr(o,e.memoizedState)&&(rc=!0,d&&(n=da,n!==null)))throw n;e.memoizedState=o,e.baseState=s,e.baseQueue=l,r.lastRenderedState=o}return a===null&&(r.lanes=0),[e.memoizedState,r.dispatch]}function Ro(e){var t=Ao(),n=t.queue;if(n===null)throw Error(i(311));n.lastRenderedReducer=e;var r=n.dispatch,a=n.pending,o=t.memoizedState;if(a!==null){n.pending=null;var s=a=a.next;do o=e(o,s.action),s=s.next;while(s!==a);xr(o,t.memoizedState)||(rc=!0),t.memoizedState=o,t.baseQueue===null&&(t.baseState=o),n.lastRenderedState=o}return[o,r]}function zo(e,t,n){var r=H,a=Ao(),o=V;if(o){if(n===void 0)throw Error(i(407));n=n()}else n=t();var s=!xr((U||a).memoizedState,n);if(s&&(a.memoizedState=n,rc=!0),a=a.queue,us(Ho.bind(null,r,a,e),[e]),a.getSnapshot!==t||s||fo!==null&&fo.memoizedState.tag&1){if(r.flags|=2048,as(9,{destroy:void 0},Vo.bind(null,r,a,n,t),null),q===null)throw Error(i(349));o||uo&127||Bo(r,t,n)}return n}function Bo(e,t,n){e.flags|=16384,e={getSnapshot:t,value:n},t=H.updateQueue,t===null?(t=jo(),H.updateQueue=t,t.stores=[e]):(n=t.stores,n===null?t.stores=[e]:n.push(e))}function Vo(e,t,n,r){t.value=n,t.getSnapshot=r,Uo(t)&&Wo(e)}function Ho(e,t,n){return n(function(){Uo(t)&&Wo(e)})}function Uo(e){var t=e.getSnapshot;e=e.value;try{var n=t();return!xr(e,n)}catch{return!0}}function Wo(e){var t=ni(e,2);t!==null&&hu(t,e,2)}function Go(e){var t=ko();if(typeof e==`function`){var n=e;if(e=n(),ho){Ie(!0);try{n()}finally{Ie(!1)}}}return t.memoizedState=t.baseState=e,t.queue={pending:null,lanes:0,dispatch:null,lastRenderedReducer:Fo,lastRenderedState:e},t}function Ko(e,t,n,r){return e.baseState=n,Lo(e,U,typeof r==`function`?r:Fo)}function qo(e,t,n,r,a){if(Fs(e))throw Error(i(485));if(e=t.action,e!==null){var o={payload:a,action:e,next:null,isTransition:!0,status:`pending`,value:null,reason:null,listeners:[],then:function(e){o.listeners.push(e)}};P.T===null?o.isTransition=!1:n(!0),r(o),n=t.pending,n===null?(o.next=t.pending=o,Jo(t,o)):(o.next=n.next,t.pending=n.next=o)}}function Jo(e,t){var n=t.action,r=t.payload,i=e.state;if(t.isTransition){var a=P.T,o={};P.T=o;try{var s=n(i,r),c=P.S;c!==null&&c(o,s),Yo(e,t,s)}catch(n){Zo(e,t,n)}finally{a!==null&&o.types!==null&&(a.types=o.types),P.T=a}}else try{a=n(i,r),Yo(e,t,a)}catch(n){Zo(e,t,n)}}function Yo(e,t,n){typeof n==`object`&&n&&typeof n.then==`function`?n.then(function(n){Xo(e,t,n)},function(n){return Zo(e,t,n)}):Xo(e,t,n)}function Xo(e,t,n){t.status=`fulfilled`,t.value=n,Qo(t),e.state=n,t=e.pending,t!==null&&(n=t.next,n===t?e.pending=null:(n=n.next,t.next=n,Jo(e,n)))}function Zo(e,t,n){var r=e.pending;if(e.pending=null,r!==null){r=r.next;do t.status=`rejected`,t.reason=n,Qo(t),t=t.next;while(t!==r)}e.action=null}function Qo(e){e=e.listeners;for(var t=0;t<e.length;t++)(0,e[t])()}function $o(e,t){return t}function es(e,t){if(V){var n=q.formState;if(n!==null){a:{var r=H;if(V){if(B){b:{for(var i=B,a=Pi;i.nodeType!==8;){if(!a){i=null;break b}if(i=cf(i.nextSibling),i===null){i=null;break b}}a=i.data,i=a===`F!`||a===`F`?i:null}if(i){B=cf(i.nextSibling),r=i.data===`F!`;break a}}Ii(r)}r=!1}r&&(t=n[0])}}return n=ko(),n.memoizedState=n.baseState=t,r={pending:null,lanes:0,dispatch:null,lastRenderedReducer:$o,lastRenderedState:t},n.queue=r,n=Ms.bind(null,H,r),r.dispatch=n,r=Go(!1),a=Ps.bind(null,H,!1,r.queue),r=ko(),i={state:t,dispatch:null,action:e,pending:null},r.queue=i,n=qo.bind(null,H,i,a,n),i.dispatch=n,r.memoizedState=e,[t,n,!1]}function ts(e){return ns(Ao(),U,e)}function ns(e,t,n){if(t=Lo(e,t,$o)[0],e=Io(Fo)[0],typeof t==`object`&&t&&typeof t.then==`function`)try{var r=Mo(t)}catch(e){throw e===ba?Sa:e}else r=t;t=Ao();var i=t.queue,a=i.dispatch;return n!==t.memoizedState&&(H.flags|=2048,as(9,{destroy:void 0},rs.bind(null,i,n),null)),[r,a,e]}function rs(e,t){e.action=t}function is(e){var t=Ao(),n=U;if(n!==null)return ns(t,n,e);Ao(),t=t.memoizedState,n=Ao();var r=n.queue.dispatch;return n.memoizedState=e,[t,r,!1]}function as(e,t,n,r){return e={tag:e,create:n,deps:r,inst:t,next:null},t=H.updateQueue,t===null&&(t=jo(),H.updateQueue=t),n=t.lastEffect,n===null?t.lastEffect=e.next=e:(r=n.next,n.next=e,e.next=r,t.lastEffect=e),e}function os(){return Ao().memoizedState}function ss(e,t,n,r){var i=ko();H.flags|=e,i.memoizedState=as(1|t,{destroy:void 0},n,r===void 0?null:r)}function cs(e,t,n,r){var i=Ao();r=r===void 0?null:r;var a=i.memoizedState.inst;U!==null&&r!==null&&xo(r,U.memoizedState.deps)?i.memoizedState=as(t,a,n,r):(H.flags|=e,i.memoizedState=as(1|t,a,n,r))}function ls(e,t){ss(8390656,8,e,t)}function us(e,t){cs(2048,8,e,t)}function ds(e){H.flags|=4;var t=H.updateQueue;if(t===null)t=jo(),H.updateQueue=t,t.events=[e];else{var n=t.events;n===null?t.events=[e]:n.push(e)}}function fs(e){var t=Ao().memoizedState;return ds({ref:t,nextImpl:e}),function(){if(K&2)throw Error(i(440));return t.impl.apply(void 0,arguments)}}function ps(e,t){return cs(4,2,e,t)}function ms(e,t){return cs(4,4,e,t)}function hs(e,t){if(typeof t==`function`){e=e();var n=t(e);return function(){typeof n==`function`?n():t(null)}}if(t!=null)return e=e(),t.current=e,function(){t.current=null}}function gs(e,t,n){n=n==null?null:n.concat([e]),cs(4,4,hs.bind(null,t,e),n)}function _s(){}function vs(e,t){var n=Ao();t=t===void 0?null:t;var r=n.memoizedState;return t!==null&&xo(t,r[1])?r[0]:(n.memoizedState=[e,t],e)}function ys(e,t){var n=Ao();t=t===void 0?null:t;var r=n.memoizedState;if(t!==null&&xo(t,r[1]))return r[0];if(r=e(),ho){Ie(!0);try{e()}finally{Ie(!1)}}return n.memoizedState=[r,t],r}function bs(e,t,n){return n===void 0||uo&1073741824&&!(Y&261930)?e.memoizedState=t:(e.memoizedState=n,e=mu(),H.lanes|=e,Gl|=e,n)}function xs(e,t,n,r){return xr(n,t)?n:Xa.current===null?!(uo&42)||uo&1073741824&&!(Y&261930)?(rc=!0,e.memoizedState=n):(e=mu(),H.lanes|=e,Gl|=e,t):(e=bs(e,n,r),xr(e,t)||(rc=!0),e)}function Ss(e,t,n,r,i){var a=F.p;F.p=a!==0&&8>a?a:8;var o=P.T,s={};P.T=s,Ps(e,!1,t,n);try{var c=i(),l=P.S;l!==null&&l(s,c),typeof c==`object`&&c&&typeof c.then==`function`?Ns(e,t,ma(c,r),pu(e)):Ns(e,t,r,pu(e))}catch(n){Ns(e,t,{then:function(){},status:`rejected`,reason:n},pu())}finally{F.p=a,o!==null&&s.types!==null&&(o.types=s.types),P.T=o}}function Cs(){}function ws(e,t,n,r){if(e.tag!==5)throw Error(i(476));var a=Ts(e).queue;Ss(e,a,t,ne,n===null?Cs:function(){return Es(e),n(r)})}function Ts(e){var t=e.memoizedState;if(t!==null)return t;t={memoizedState:ne,baseState:ne,baseQueue:null,queue:{pending:null,lanes:0,dispatch:null,lastRenderedReducer:Fo,lastRenderedState:ne},next:null};var n={};return t.next={memoizedState:n,baseState:n,baseQueue:null,queue:{pending:null,lanes:0,dispatch:null,lastRenderedReducer:Fo,lastRenderedState:n},next:null},e.memoizedState=t,e=e.alternate,e!==null&&(e.memoizedState=t),t}function Es(e){var t=Ts(e);t.next===null&&(t=e.alternate.memoizedState),Ns(e,t.next.queue,{},pu())}function Ds(){return $i(Qf)}function Os(){return Ao().memoizedState}function ks(){return Ao().memoizedState}function As(e){for(var t=e.return;t!==null;){switch(t.tag){case 24:case 3:var n=pu();e=Va(n);var r=Ha(t,e,n);r!==null&&(hu(r,t,n),Ua(r,t,n)),t={cache:oa()},e.payload=t;return}t=t.return}}function js(e,t,n){var r=pu();n={lane:r,revertLane:0,gesture:null,action:n,hasEagerState:!1,eagerState:null,next:null},Fs(e)?Is(t,n):(n=ti(e,t,n,r),n!==null&&(hu(n,e,r),Ls(n,t,r)))}function Ms(e,t,n){Ns(e,t,n,pu())}function Ns(e,t,n,r){var i={lane:r,revertLane:0,gesture:null,action:n,hasEagerState:!1,eagerState:null,next:null};if(Fs(e))Is(t,i);else{var a=e.alternate;if(e.lanes===0&&(a===null||a.lanes===0)&&(a=t.lastRenderedReducer,a!==null))try{var o=t.lastRenderedState,s=a(o,n);if(i.hasEagerState=!0,i.eagerState=s,xr(s,o))return ei(e,t,i,0),q===null&&$r(),!1}catch{}if(n=ti(e,t,i,r),n!==null)return hu(n,e,r),Ls(n,t,r),!0}return!1}function Ps(e,t,n,r){if(r={lane:2,revertLane:dd(),gesture:null,action:r,hasEagerState:!1,eagerState:null,next:null},Fs(e)){if(t)throw Error(i(479))}else t=ti(e,n,r,2),t!==null&&hu(t,e,2)}function Fs(e){var t=e.alternate;return e===H||t!==null&&t===H}function Is(e,t){mo=po=!0;var n=e.pending;n===null?t.next=t:(t.next=n.next,n.next=t),e.pending=t}function Ls(e,t,n){if(n&4194048){var r=t.lanes;r&=e.pendingLanes,n|=r,t.lanes=n,$e(e,n)}}var Rs={readContext:$i,use:No,useCallback:bo,useContext:bo,useEffect:bo,useImperativeHandle:bo,useLayoutEffect:bo,useInsertionEffect:bo,useMemo:bo,useReducer:bo,useRef:bo,useState:bo,useDebugValue:bo,useDeferredValue:bo,useTransition:bo,useSyncExternalStore:bo,useId:bo,useHostTransitionStatus:bo,useFormState:bo,useActionState:bo,useOptimistic:bo,useMemoCache:bo,useCacheRefresh:bo};Rs.useEffectEvent=bo;var zs={readContext:$i,use:No,useCallback:function(e,t){return ko().memoizedState=[e,t===void 0?null:t],e},useContext:$i,useEffect:ls,useImperativeHandle:function(e,t,n){n=n==null?null:n.concat([e]),ss(4194308,4,hs.bind(null,t,e),n)},useLayoutEffect:function(e,t){return ss(4194308,4,e,t)},useInsertionEffect:function(e,t){ss(4,2,e,t)},useMemo:function(e,t){var n=ko();t=t===void 0?null:t;var r=e();if(ho){Ie(!0);try{e()}finally{Ie(!1)}}return n.memoizedState=[r,t],r},useReducer:function(e,t,n){var r=ko();if(n!==void 0){var i=n(t);if(ho){Ie(!0);try{n(t)}finally{Ie(!1)}}}else i=t;return r.memoizedState=r.baseState=i,e={pending:null,lanes:0,dispatch:null,lastRenderedReducer:e,lastRenderedState:i},r.queue=e,e=e.dispatch=js.bind(null,H,e),[r.memoizedState,e]},useRef:function(e){var t=ko();return e={current:e},t.memoizedState=e},useState:function(e){e=Go(e);var t=e.queue,n=Ms.bind(null,H,t);return t.dispatch=n,[e.memoizedState,n]},useDebugValue:_s,useDeferredValue:function(e,t){return bs(ko(),e,t)},useTransition:function(){var e=Go(!1);return e=Ss.bind(null,H,e.queue,!0,!1),ko().memoizedState=e,[!1,e]},useSyncExternalStore:function(e,t,n){var r=H,a=ko();if(V){if(n===void 0)throw Error(i(407));n=n()}else{if(n=t(),q===null)throw Error(i(349));Y&127||Bo(r,t,n)}a.memoizedState=n;var o={value:n,getSnapshot:t};return a.queue=o,ls(Ho.bind(null,r,o,e),[e]),r.flags|=2048,as(9,{destroy:void 0},Vo.bind(null,r,o,n,t),null),n},useId:function(){var e=ko(),t=q.identifierPrefix;if(V){var n=Ei,r=Ti;n=(r&~(1<<32-Le(r)-1)).toString(32)+n,t=`_`+t+`R_`+n,n=go++,0<n&&(t+=`H`+n.toString(32)),t+=`_`}else n=yo++,t=`_`+t+`r_`+n.toString(32)+`_`;return e.memoizedState=t},useHostTransitionStatus:Ds,useFormState:es,useActionState:es,useOptimistic:function(e){var t=ko();t.memoizedState=t.baseState=e;var n={pending:null,lanes:0,dispatch:null,lastRenderedReducer:null,lastRenderedState:null};return t.queue=n,t=Ps.bind(null,H,!0,n),n.dispatch=t,[e,t]},useMemoCache:Po,useCacheRefresh:function(){return ko().memoizedState=As.bind(null,H)},useEffectEvent:function(e){var t=ko(),n={impl:e};return t.memoizedState=n,function(){if(K&2)throw Error(i(440));return n.impl.apply(void 0,arguments)}}},Bs={readContext:$i,use:No,useCallback:vs,useContext:$i,useEffect:us,useImperativeHandle:gs,useInsertionEffect:ps,useLayoutEffect:ms,useMemo:ys,useReducer:Io,useRef:os,useState:function(){return Io(Fo)},useDebugValue:_s,useDeferredValue:function(e,t){return xs(Ao(),U.memoizedState,e,t)},useTransition:function(){var e=Io(Fo)[0],t=Ao().memoizedState;return[typeof e==`boolean`?e:Mo(e),t]},useSyncExternalStore:zo,useId:Os,useHostTransitionStatus:Ds,useFormState:ts,useActionState:ts,useOptimistic:function(e,t){return Ko(Ao(),U,e,t)},useMemoCache:Po,useCacheRefresh:ks};Bs.useEffectEvent=fs;var Vs={readContext:$i,use:No,useCallback:vs,useContext:$i,useEffect:us,useImperativeHandle:gs,useInsertionEffect:ps,useLayoutEffect:ms,useMemo:ys,useReducer:Ro,useRef:os,useState:function(){return Ro(Fo)},useDebugValue:_s,useDeferredValue:function(e,t){var n=Ao();return U===null?bs(n,e,t):xs(n,U.memoizedState,e,t)},useTransition:function(){var e=Ro(Fo)[0],t=Ao().memoizedState;return[typeof e==`boolean`?e:Mo(e),t]},useSyncExternalStore:zo,useId:Os,useHostTransitionStatus:Ds,useFormState:is,useActionState:is,useOptimistic:function(e,t){var n=Ao();return U===null?(n.baseState=e,[e,n.queue.dispatch]):Ko(n,U,e,t)},useMemoCache:Po,useCacheRefresh:ks};Vs.useEffectEvent=fs;function Hs(e,t,n,r){t=e.memoizedState,n=n(r,t),n=n==null?t:h({},t,n),e.memoizedState=n,e.lanes===0&&(e.updateQueue.baseState=n)}var Us={enqueueSetState:function(e,t,n){e=e._reactInternals;var r=pu(),i=Va(r);i.payload=t,n!=null&&(i.callback=n),t=Ha(e,i,r),t!==null&&(hu(t,e,r),Ua(t,e,r))},enqueueReplaceState:function(e,t,n){e=e._reactInternals;var r=pu(),i=Va(r);i.tag=1,i.payload=t,n!=null&&(i.callback=n),t=Ha(e,i,r),t!==null&&(hu(t,e,r),Ua(t,e,r))},enqueueForceUpdate:function(e,t){e=e._reactInternals;var n=pu(),r=Va(n);r.tag=2,t!=null&&(r.callback=t),t=Ha(e,r,n),t!==null&&(hu(t,e,n),Ua(t,e,n))}};function Ws(e,t,n,r,i,a,o){return e=e.stateNode,typeof e.shouldComponentUpdate==`function`?e.shouldComponentUpdate(r,a,o):t.prototype&&t.prototype.isPureReactComponent?!Sr(n,r)||!Sr(i,a):!0}function Gs(e,t,n,r){e=t.state,typeof t.componentWillReceiveProps==`function`&&t.componentWillReceiveProps(n,r),typeof t.UNSAFE_componentWillReceiveProps==`function`&&t.UNSAFE_componentWillReceiveProps(n,r),t.state!==e&&Us.enqueueReplaceState(t,t.state,null)}function Ks(e,t){var n=t;if(`ref`in t)for(var r in n={},t)r!==`ref`&&(n[r]=t[r]);if(e=e.defaultProps)for(var i in n===t&&(n=h({},n)),e)n[i]===void 0&&(n[i]=e[i]);return n}function qs(e){Yr(e)}function Js(e){console.error(e)}function Ys(e){Yr(e)}function Xs(e,t){try{var n=e.onUncaughtError;n(t.value,{componentStack:t.stack})}catch(e){setTimeout(function(){throw e})}}function Zs(e,t,n){try{var r=e.onCaughtError;r(n.value,{componentStack:n.stack,errorBoundary:t.tag===1?t.stateNode:null})}catch(e){setTimeout(function(){throw e})}}function Qs(e,t,n){return n=Va(n),n.tag=3,n.payload={element:null},n.callback=function(){Xs(e,t)},n}function $s(e){return e=Va(e),e.tag=3,e}function ec(e,t,n,r){var i=n.type.getDerivedStateFromError;if(typeof i==`function`){var a=r.value;e.payload=function(){return i(a)},e.callback=function(){Zs(t,n,r)}}var o=n.stateNode;o!==null&&typeof o.componentDidCatch==`function`&&(e.callback=function(){Zs(t,n,r),typeof i!=`function`&&(ru===null?ru=new Set([this]):ru.add(this));var e=r.stack;this.componentDidCatch(r.value,{componentStack:e===null?``:e})})}function tc(e,t,n,r,a){if(n.flags|=32768,typeof r==`object`&&r&&typeof r.then==`function`){if(t=n.alternate,t!==null&&Xi(t,n,a,!0),n=to.current,n!==null){switch(n.tag){case 31:case 13:return no===null?Du():n.alternate===null&&Wl===0&&(Wl=3),n.flags&=-257,n.flags|=65536,n.lanes=a,r===Ca?n.flags|=16384:(t=n.updateQueue,t===null?n.updateQueue=new Set([r]):t.add(r),Gu(e,r,a)),!1;case 22:return n.flags|=65536,r===Ca?n.flags|=16384:(t=n.updateQueue,t===null?(t={transitions:null,markerInstances:null,retryQueue:new Set([r])},n.updateQueue=t):(n=t.retryQueue,n===null?t.retryQueue=new Set([r]):n.add(r)),Gu(e,r,a)),!1}throw Error(i(435,n.tag))}return Gu(e,r,a),Du(),!1}if(V)return t=to.current,t===null?(r!==Fi&&(t=Error(i(423),{cause:r}),Hi(_i(t,n))),e=e.current.alternate,e.flags|=65536,a&=-a,e.lanes|=a,r=_i(r,n),a=Qs(e.stateNode,r,a),Wa(e,a),Wl!==4&&(Wl=2)):(!(t.flags&65536)&&(t.flags|=256),t.flags|=65536,t.lanes=a,r!==Fi&&(e=Error(i(422),{cause:r}),Hi(_i(e,n)))),!1;var o=Error(i(520),{cause:r});if(o=_i(o,n),Xl===null?Xl=[o]:Xl.push(o),Wl!==4&&(Wl=2),t===null)return!0;r=_i(r,n),n=t;do{switch(n.tag){case 3:return n.flags|=65536,e=a&-a,n.lanes|=e,e=Qs(n.stateNode,r,e),Wa(n,e),!1;case 1:if(t=n.type,o=n.stateNode,!(n.flags&128)&&(typeof t.getDerivedStateFromError==`function`||o!==null&&typeof o.componentDidCatch==`function`&&(ru===null||!ru.has(o))))return n.flags|=65536,a&=-a,n.lanes|=a,a=$s(a),ec(a,e,n,r),Wa(n,a),!1}n=n.return}while(n!==null);return!1}var nc=Error(i(461)),rc=!1;function ic(e,t,n,r){t.child=e===null?La(t,null,n,r):Ia(t,e.child,n,r)}function ac(e,t,n,r,i){n=n.render;var a=t.ref;if(`ref`in r){var o={};for(var s in r)s!==`ref`&&(o[s]=r[s])}else o=r;return Qi(t),r=So(e,t,n,o,a,i),s=Eo(),e!==null&&!rc?(Do(e,t,i),kc(e,t,i)):(V&&s&&ki(t),t.flags|=1,ic(e,t,r,i),t.child)}function oc(e,t,n,r,i){if(e===null){var a=n.type;return typeof a==`function`&&!ci(a)&&a.defaultProps===void 0&&n.compare===null?(t.tag=15,t.type=a,sc(e,t,a,r,i)):(e=di(n.type,null,r,t,t.mode,i),e.ref=t.ref,e.return=t,t.child=e)}if(a=e.child,!Ac(e,i)){var o=a.memoizedProps;if(n=n.compare,n=n===null?Sr:n,n(o,r)&&e.ref===t.ref)return kc(e,t,i)}return t.flags|=1,e=li(a,r),e.ref=t.ref,e.return=t,t.child=e}function sc(e,t,n,r,i){if(e!==null){var a=e.memoizedProps;if(Sr(a,r)&&e.ref===t.ref)if(rc=!1,t.pendingProps=r=a,Ac(e,i))e.flags&131072&&(rc=!0);else return t.lanes=e.lanes,kc(e,t,i)}return hc(e,t,n,r,i)}function cc(e,t,n,r){var i=r.children,a=e===null?null:e.memoizedState;if(e===null&&t.stateNode===null&&(t.stateNode={_visibility:1,_pendingMarkers:null,_retryCache:null,_transitions:null}),r.mode===`hidden`){if(t.flags&128){if(a=a===null?n:a.baseLanes|n,e!==null){for(r=t.child=e.child,i=0;r!==null;)i=i|r.lanes|r.childLanes,r=r.sibling;r=i&~a}else r=0,t.child=null;return uc(e,t,a,n,r)}if(n&536870912)t.memoizedState={baseLanes:0,cachePool:null},e!==null&&va(t,a===null?null:a.cachePool),a===null?$a():Qa(t,a),ao(t);else return r=t.lanes=536870912,uc(e,t,a===null?n:a.baseLanes|n,n,r)}else a===null?(e!==null&&va(t,null),$a(),oo(t)):(va(t,a.cachePool),Qa(t,a),oo(t),t.memoizedState=null);return ic(e,t,i,n),t.child}function lc(e,t){return e!==null&&e.tag===22||t.stateNode!==null||(t.stateNode={_visibility:1,_pendingMarkers:null,_retryCache:null,_transitions:null}),t.sibling}function uc(e,t,n,r,i){var a=_a();return a=a===null?null:{parent:aa._currentValue,pool:a},t.memoizedState={baseLanes:n,cachePool:a},e!==null&&va(t,null),$a(),ao(t),e!==null&&Xi(e,t,r,!0),t.childLanes=i,null}function dc(e,t){return t=wc({mode:t.mode,children:t.children},e.mode),t.ref=e.ref,e.child=t,t.return=e,t}function fc(e,t,n){return Ia(t,e.child,null,n),e=dc(t,t.pendingProps),e.flags|=2,so(t),t.memoizedState=null,e}function pc(e,t,n){var r=t.pendingProps,a=(t.flags&128)!=0;if(t.flags&=-129,e===null){if(V){if(r.mode===`hidden`)return e=dc(t,r),t.lanes=536870912,lc(null,e);if(io(t),(e=B)?(e=rf(e,Pi),e=e!==null&&e.data===`&`?e:null,e!==null&&(t.memoizedState={dehydrated:e,treeContext:wi===null?null:{id:Ti,overflow:Ei},retryLane:536870912,hydrationErrors:null},n=mi(e),n.return=t,t.child=n,Mi=t,B=null)):e=null,e===null)throw Ii(t);return t.lanes=536870912,null}return dc(t,r)}var o=e.memoizedState;if(o!==null){var s=o.dehydrated;if(io(t),a)if(t.flags&256)t.flags&=-257,t=fc(e,t,n);else if(t.memoizedState!==null)t.child=e.child,t.flags|=128,t=null;else throw Error(i(558));else if(rc||Xi(e,t,n,!1),a=(n&e.childLanes)!==0,rc||a){if(r=q,r!==null&&(s=et(r,n),s!==0&&s!==o.retryLane))throw o.retryLane=s,ni(e,s),hu(r,e,s),nc;Du(),t=fc(e,t,n)}else e=o.treeContext,B=cf(s.nextSibling),Mi=t,V=!0,Ni=null,Pi=!1,e!==null&&ji(t,e),t=dc(t,r),t.flags|=4096;return t}return e=li(e.child,{mode:r.mode,children:r.children}),e.ref=t.ref,t.child=e,e.return=t,e}function mc(e,t){var n=t.ref;if(n===null)e!==null&&e.ref!==null&&(t.flags|=4194816);else{if(typeof n!=`function`&&typeof n!=`object`)throw Error(i(284));(e===null||e.ref!==n)&&(t.flags|=4194816)}}function hc(e,t,n,r,i){return Qi(t),n=So(e,t,n,r,void 0,i),r=Eo(),e!==null&&!rc?(Do(e,t,i),kc(e,t,i)):(V&&r&&ki(t),t.flags|=1,ic(e,t,n,i),t.child)}function gc(e,t,n,r,i,a){return Qi(t),t.updateQueue=null,n=wo(t,r,n,i),Co(e),r=Eo(),e!==null&&!rc?(Do(e,t,a),kc(e,t,a)):(V&&r&&ki(t),t.flags|=1,ic(e,t,n,a),t.child)}function _c(e,t,n,r,i){if(Qi(t),t.stateNode===null){var a=ai,o=n.contextType;typeof o==`object`&&o&&(a=$i(o)),a=new n(r,a),t.memoizedState=a.state!==null&&a.state!==void 0?a.state:null,a.updater=Us,t.stateNode=a,a._reactInternals=t,a=t.stateNode,a.props=r,a.state=t.memoizedState,a.refs={},za(t),o=n.contextType,a.context=typeof o==`object`&&o?$i(o):ai,a.state=t.memoizedState,o=n.getDerivedStateFromProps,typeof o==`function`&&(Hs(t,n,o,r),a.state=t.memoizedState),typeof n.getDerivedStateFromProps==`function`||typeof a.getSnapshotBeforeUpdate==`function`||typeof a.UNSAFE_componentWillMount!=`function`&&typeof a.componentWillMount!=`function`||(o=a.state,typeof a.componentWillMount==`function`&&a.componentWillMount(),typeof a.UNSAFE_componentWillMount==`function`&&a.UNSAFE_componentWillMount(),o!==a.state&&Us.enqueueReplaceState(a,a.state,null),qa(t,r,a,i),Ka(),a.state=t.memoizedState),typeof a.componentDidMount==`function`&&(t.flags|=4194308),r=!0}else if(e===null){a=t.stateNode;var s=t.memoizedProps,c=Ks(n,s);a.props=c;var l=a.context,u=n.contextType;o=ai,typeof u==`object`&&u&&(o=$i(u));var d=n.getDerivedStateFromProps;u=typeof d==`function`||typeof a.getSnapshotBeforeUpdate==`function`,s=t.pendingProps!==s,u||typeof a.UNSAFE_componentWillReceiveProps!=`function`&&typeof a.componentWillReceiveProps!=`function`||(s||l!==o)&&Gs(t,a,r,o),Ra=!1;var f=t.memoizedState;a.state=f,qa(t,r,a,i),Ka(),l=t.memoizedState,s||f!==l||Ra?(typeof d==`function`&&(Hs(t,n,d,r),l=t.memoizedState),(c=Ra||Ws(t,n,c,r,f,l,o))?(u||typeof a.UNSAFE_componentWillMount!=`function`&&typeof a.componentWillMount!=`function`||(typeof a.componentWillMount==`function`&&a.componentWillMount(),typeof a.UNSAFE_componentWillMount==`function`&&a.UNSAFE_componentWillMount()),typeof a.componentDidMount==`function`&&(t.flags|=4194308)):(typeof a.componentDidMount==`function`&&(t.flags|=4194308),t.memoizedProps=r,t.memoizedState=l),a.props=r,a.state=l,a.context=o,r=c):(typeof a.componentDidMount==`function`&&(t.flags|=4194308),r=!1)}else{a=t.stateNode,Ba(e,t),o=t.memoizedProps,u=Ks(n,o),a.props=u,d=t.pendingProps,f=a.context,l=n.contextType,c=ai,typeof l==`object`&&l&&(c=$i(l)),s=n.getDerivedStateFromProps,(l=typeof s==`function`||typeof a.getSnapshotBeforeUpdate==`function`)||typeof a.UNSAFE_componentWillReceiveProps!=`function`&&typeof a.componentWillReceiveProps!=`function`||(o!==d||f!==c)&&Gs(t,a,r,c),Ra=!1,f=t.memoizedState,a.state=f,qa(t,r,a,i),Ka();var p=t.memoizedState;o!==d||f!==p||Ra||e!==null&&e.dependencies!==null&&Zi(e.dependencies)?(typeof s==`function`&&(Hs(t,n,s,r),p=t.memoizedState),(u=Ra||Ws(t,n,u,r,f,p,c)||e!==null&&e.dependencies!==null&&Zi(e.dependencies))?(l||typeof a.UNSAFE_componentWillUpdate!=`function`&&typeof a.componentWillUpdate!=`function`||(typeof a.componentWillUpdate==`function`&&a.componentWillUpdate(r,p,c),typeof a.UNSAFE_componentWillUpdate==`function`&&a.UNSAFE_componentWillUpdate(r,p,c)),typeof a.componentDidUpdate==`function`&&(t.flags|=4),typeof a.getSnapshotBeforeUpdate==`function`&&(t.flags|=1024)):(typeof a.componentDidUpdate!=`function`||o===e.memoizedProps&&f===e.memoizedState||(t.flags|=4),typeof a.getSnapshotBeforeUpdate!=`function`||o===e.memoizedProps&&f===e.memoizedState||(t.flags|=1024),t.memoizedProps=r,t.memoizedState=p),a.props=r,a.state=p,a.context=c,r=u):(typeof a.componentDidUpdate!=`function`||o===e.memoizedProps&&f===e.memoizedState||(t.flags|=4),typeof a.getSnapshotBeforeUpdate!=`function`||o===e.memoizedProps&&f===e.memoizedState||(t.flags|=1024),r=!1)}return a=r,mc(e,t),r=(t.flags&128)!=0,a||r?(a=t.stateNode,n=r&&typeof n.getDerivedStateFromError!=`function`?null:a.render(),t.flags|=1,e!==null&&r?(t.child=Ia(t,e.child,null,i),t.child=Ia(t,null,n,i)):ic(e,t,n,i),t.memoizedState=a.state,e=t.child):e=kc(e,t,i),e}function vc(e,t,n,r){return Bi(),t.flags|=256,ic(e,t,n,r),t.child}var yc={dehydrated:null,treeContext:null,retryLane:0,hydrationErrors:null};function bc(e){return{baseLanes:e,cachePool:ya()}}function xc(e,t,n){return e=e===null?0:e.childLanes&~n,t&&(e|=Jl),e}function Sc(e,t,n){var r=t.pendingProps,a=!1,o=(t.flags&128)!=0,s;if((s=o)||(s=e!==null&&e.memoizedState===null?!1:(co.current&2)!=0),s&&(a=!0,t.flags&=-129),s=(t.flags&32)!=0,t.flags&=-33,e===null){if(V){if(a?ro(t):oo(t),(e=B)?(e=rf(e,Pi),e=e!==null&&e.data!==`&`?e:null,e!==null&&(t.memoizedState={dehydrated:e,treeContext:wi===null?null:{id:Ti,overflow:Ei},retryLane:536870912,hydrationErrors:null},n=mi(e),n.return=t,t.child=n,Mi=t,B=null)):e=null,e===null)throw Ii(t);return of(e)?t.lanes=32:t.lanes=536870912,null}var c=r.children;return r=r.fallback,a?(oo(t),a=t.mode,c=wc({mode:`hidden`,children:c},a),r=fi(r,a,n,null),c.return=t,r.return=t,c.sibling=r,t.child=c,r=t.child,r.memoizedState=bc(n),r.childLanes=xc(e,s,n),t.memoizedState=yc,lc(null,r)):(ro(t),Cc(t,c))}var l=e.memoizedState;if(l!==null&&(c=l.dehydrated,c!==null)){if(o)t.flags&256?(ro(t),t.flags&=-257,t=Tc(e,t,n)):t.memoizedState===null?(oo(t),c=r.fallback,a=t.mode,r=wc({mode:`visible`,children:r.children},a),c=fi(c,a,n,null),c.flags|=2,r.return=t,c.return=t,r.sibling=c,t.child=r,Ia(t,e.child,null,n),r=t.child,r.memoizedState=bc(n),r.childLanes=xc(e,s,n),t.memoizedState=yc,t=lc(null,r)):(oo(t),t.child=e.child,t.flags|=128,t=null);else if(ro(t),of(c)){if(s=c.nextSibling&&c.nextSibling.dataset,s)var u=s.dgst;s=u,r=Error(i(419)),r.stack=``,r.digest=s,Hi({value:r,source:null,stack:null}),t=Tc(e,t,n)}else if(rc||Xi(e,t,n,!1),s=(n&e.childLanes)!==0,rc||s){if(s=q,s!==null&&(r=et(s,n),r!==0&&r!==l.retryLane))throw l.retryLane=r,ni(e,r),hu(s,e,r),nc;af(c)||Du(),t=Tc(e,t,n)}else af(c)?(t.flags|=192,t.child=e.child,t=null):(e=l.treeContext,B=cf(c.nextSibling),Mi=t,V=!0,Ni=null,Pi=!1,e!==null&&ji(t,e),t=Cc(t,r.children),t.flags|=4096);return t}return a?(oo(t),c=r.fallback,a=t.mode,l=e.child,u=l.sibling,r=li(l,{mode:`hidden`,children:r.children}),r.subtreeFlags=l.subtreeFlags&65011712,u===null?(c=fi(c,a,n,null),c.flags|=2):c=li(u,c),c.return=t,r.return=t,r.sibling=c,t.child=r,lc(null,r),r=t.child,c=e.child.memoizedState,c===null?c=bc(n):(a=c.cachePool,a===null?a=ya():(l=aa._currentValue,a=a.parent===l?a:{parent:l,pool:l}),c={baseLanes:c.baseLanes|n,cachePool:a}),r.memoizedState=c,r.childLanes=xc(e,s,n),t.memoizedState=yc,lc(e.child,r)):(ro(t),n=e.child,e=n.sibling,n=li(n,{mode:`visible`,children:r.children}),n.return=t,n.sibling=null,e!==null&&(s=t.deletions,s===null?(t.deletions=[e],t.flags|=16):s.push(e)),t.child=n,t.memoizedState=null,n)}function Cc(e,t){return t=wc({mode:`visible`,children:t},e.mode),t.return=e,e.child=t}function wc(e,t){return e=si(22,e,null,t),e.lanes=0,e}function Tc(e,t,n){return Ia(t,e.child,null,n),e=Cc(t,t.pendingProps.children),e.flags|=2,t.memoizedState=null,e}function Ec(e,t,n){e.lanes|=t;var r=e.alternate;r!==null&&(r.lanes|=t),Ji(e.return,t,n)}function Dc(e,t,n,r,i,a){var o=e.memoizedState;o===null?e.memoizedState={isBackwards:t,rendering:null,renderingStartTime:0,last:r,tail:n,tailMode:i,treeForkCount:a}:(o.isBackwards=t,o.rendering=null,o.renderingStartTime=0,o.last=r,o.tail=n,o.tailMode=i,o.treeForkCount=a)}function Oc(e,t,n){var r=t.pendingProps,i=r.revealOrder,a=r.tail;r=r.children;var o=co.current,s=(o&2)!=0;if(s?(o=o&1|2,t.flags|=128):o&=1,L(co,o),ic(e,t,r,n),r=V?xi:0,!s&&e!==null&&e.flags&128)a:for(e=t.child;e!==null;){if(e.tag===13)e.memoizedState!==null&&Ec(e,n,t);else if(e.tag===19)Ec(e,n,t);else if(e.child!==null){e.child.return=e,e=e.child;continue}if(e===t)break a;for(;e.sibling===null;){if(e.return===null||e.return===t)break a;e=e.return}e.sibling.return=e.return,e=e.sibling}switch(i){case`forwards`:for(n=t.child,i=null;n!==null;)e=n.alternate,e!==null&&lo(e)===null&&(i=n),n=n.sibling;n=i,n===null?(i=t.child,t.child=null):(i=n.sibling,n.sibling=null),Dc(t,!1,i,n,a,r);break;case`backwards`:case`unstable_legacy-backwards`:for(n=null,i=t.child,t.child=null;i!==null;){if(e=i.alternate,e!==null&&lo(e)===null){t.child=i;break}e=i.sibling,i.sibling=n,n=i,i=e}Dc(t,!0,n,null,a,r);break;case`together`:Dc(t,!1,null,null,void 0,r);break;default:t.memoizedState=null}return t.child}function kc(e,t,n){if(e!==null&&(t.dependencies=e.dependencies),Gl|=t.lanes,(n&t.childLanes)===0)if(e!==null){if(Xi(e,t,n,!1),(n&t.childLanes)===0)return null}else return null;if(e!==null&&t.child!==e.child)throw Error(i(153));if(t.child!==null){for(e=t.child,n=li(e,e.pendingProps),t.child=n,n.return=t;e.sibling!==null;)e=e.sibling,n=n.sibling=li(e,e.pendingProps),n.return=t;n.sibling=null}return t.child}function Ac(e,t){return(e.lanes&t)===0?(e=e.dependencies,!!(e!==null&&Zi(e))):!0}function jc(e,t,n){switch(t.tag){case 3:ue(t,t.stateNode.containerInfo),Ki(t,aa,e.memoizedState.cache),Bi();break;case 27:case 5:fe(t);break;case 4:ue(t,t.stateNode.containerInfo);break;case 10:Ki(t,t.type,t.memoizedProps.value);break;case 31:if(t.memoizedState!==null)return t.flags|=128,io(t),null;break;case 13:var r=t.memoizedState;if(r!==null)return r.dehydrated===null?(n&t.child.childLanes)===0?(ro(t),e=kc(e,t,n),e===null?null:e.sibling):Sc(e,t,n):(ro(t),t.flags|=128,null);ro(t);break;case 19:var i=(e.flags&128)!=0;if(r=(n&t.childLanes)!==0,r||=(Xi(e,t,n,!1),(n&t.childLanes)!==0),i){if(r)return Oc(e,t,n);t.flags|=128}if(i=t.memoizedState,i!==null&&(i.rendering=null,i.tail=null,i.lastEffect=null),L(co,co.current),r)break;return null;case 22:return t.lanes=0,cc(e,t,n,t.pendingProps);case 24:Ki(t,aa,e.memoizedState.cache)}return kc(e,t,n)}function Mc(e,t,n){if(e!==null)if(e.memoizedProps!==t.pendingProps)rc=!0;else{if(!Ac(e,n)&&!(t.flags&128))return rc=!1,jc(e,t,n);rc=!!(e.flags&131072)}else rc=!1,V&&t.flags&1048576&&Oi(t,xi,t.index);switch(t.lanes=0,t.tag){case 16:a:{var r=t.pendingProps;if(e=Ea(t.elementType),t.type=e,typeof e==`function`)ci(e)?(r=Ks(e,r),t.tag=1,t=_c(null,t,e,r,n)):(t.tag=0,t=hc(null,t,e,r,n));else{if(e!=null){var a=e.$$typeof;if(a===w){t.tag=11,t=ac(null,t,e,r,n);break a}else if(a===D){t.tag=14,t=oc(null,t,e,r,n);break a}}throw t=M(e)||e,Error(i(306,t,``))}}return t;case 0:return hc(e,t,t.type,t.pendingProps,n);case 1:return r=t.type,a=Ks(r,t.pendingProps),_c(e,t,r,a,n);case 3:a:{if(ue(t,t.stateNode.containerInfo),e===null)throw Error(i(387));r=t.pendingProps;var o=t.memoizedState;a=o.element,Ba(e,t),qa(t,r,null,n);var s=t.memoizedState;if(r=s.cache,Ki(t,aa,r),r!==o.cache&&Yi(t,[aa],n,!0),Ka(),r=s.element,o.isDehydrated)if(o={element:r,isDehydrated:!1,cache:s.cache},t.updateQueue.baseState=o,t.memoizedState=o,t.flags&256){t=vc(e,t,r,n);break a}else if(r!==a){a=_i(Error(i(424)),t),Hi(a),t=vc(e,t,r,n);break a}else{switch(e=t.stateNode.containerInfo,e.nodeType){case 9:e=e.body;break;default:e=e.nodeName===`HTML`?e.ownerDocument.body:e}for(B=cf(e.firstChild),Mi=t,V=!0,Ni=null,Pi=!0,n=La(t,null,r,n),t.child=n;n;)n.flags=n.flags&-3|4096,n=n.sibling}else{if(Bi(),r===a){t=kc(e,t,n);break a}ic(e,t,r,n)}t=t.child}return t;case 26:return mc(e,t),e===null?(n=kf(t.type,null,t.pendingProps,null))?t.memoizedState=n:V||(n=t.type,e=t.pendingProps,r=Bd(ce.current).createElement(n),r[at]=t,r[ot]=e,Pd(r,n,e),vt(r),t.stateNode=r):t.memoizedState=kf(t.type,e.memoizedProps,t.pendingProps,e.memoizedState),null;case 27:return fe(t),e===null&&V&&(r=t.stateNode=ff(t.type,t.pendingProps,ce.current),Mi=t,Pi=!0,a=B,Zd(t.type)?(lf=a,B=cf(r.firstChild)):B=a),ic(e,t,t.pendingProps.children,n),mc(e,t),e===null&&(t.flags|=4194304),t.child;case 5:return e===null&&V&&((a=r=B)&&(r=tf(r,t.type,t.pendingProps,Pi),r===null?a=!1:(t.stateNode=r,Mi=t,B=cf(r.firstChild),Pi=!1,a=!0)),a||Ii(t)),fe(t),a=t.type,o=t.pendingProps,s=e===null?null:e.memoizedProps,r=o.children,Ud(a,o)?r=null:s!==null&&Ud(a,s)&&(t.flags|=32),t.memoizedState!==null&&(a=So(e,t,To,null,null,n),Qf._currentValue=a),mc(e,t),ic(e,t,r,n),t.child;case 6:return e===null&&V&&((e=n=B)&&(n=nf(n,t.pendingProps,Pi),n===null?e=!1:(t.stateNode=n,Mi=t,B=null,e=!0)),e||Ii(t)),null;case 13:return Sc(e,t,n);case 4:return ue(t,t.stateNode.containerInfo),r=t.pendingProps,e===null?t.child=Ia(t,null,r,n):ic(e,t,r,n),t.child;case 11:return ac(e,t,t.type,t.pendingProps,n);case 7:return ic(e,t,t.pendingProps,n),t.child;case 8:return ic(e,t,t.pendingProps.children,n),t.child;case 12:return ic(e,t,t.pendingProps.children,n),t.child;case 10:return r=t.pendingProps,Ki(t,t.type,r.value),ic(e,t,r.children,n),t.child;case 9:return a=t.type._context,r=t.pendingProps.children,Qi(t),a=$i(a),r=r(a),t.flags|=1,ic(e,t,r,n),t.child;case 14:return oc(e,t,t.type,t.pendingProps,n);case 15:return sc(e,t,t.type,t.pendingProps,n);case 19:return Oc(e,t,n);case 31:return pc(e,t,n);case 22:return cc(e,t,n,t.pendingProps);case 24:return Qi(t),r=$i(aa),e===null?(a=_a(),a===null&&(a=q,o=oa(),a.pooledCache=o,o.refCount++,o!==null&&(a.pooledCacheLanes|=n),a=o),t.memoizedState={parent:r,cache:a},za(t),Ki(t,aa,a)):((e.lanes&n)!==0&&(Ba(e,t),qa(t,null,null,n),Ka()),a=e.memoizedState,o=t.memoizedState,a.parent===r?(r=o.cache,Ki(t,aa,r),r!==a.cache&&Yi(t,[aa],n,!0)):(a={parent:r,cache:r},t.memoizedState=a,t.lanes===0&&(t.memoizedState=t.updateQueue.baseState=a),Ki(t,aa,r))),ic(e,t,t.pendingProps.children,n),t.child;case 29:throw t.pendingProps}throw Error(i(156,t.tag))}function Nc(e){e.flags|=4}function Pc(e,t,n,r,i){if((t=(e.mode&32)!=0)&&(t=!1),t){if(e.flags|=16777216,(i&335544128)===i)if(e.stateNode.complete)e.flags|=8192;else if(wu())e.flags|=8192;else throw Da=Ca,xa}else e.flags&=-16777217}function Fc(e,t){if(t.type!==`stylesheet`||t.state.loading&4)e.flags&=-16777217;else if(e.flags|=16777216,!Wf(t))if(wu())e.flags|=8192;else throw Da=Ca,xa}function Ic(e,t){t!==null&&(e.flags|=4),e.flags&16384&&(t=e.tag===22?536870912:Je(),e.lanes|=t,Yl|=t)}function Lc(e,t){if(!V)switch(e.tailMode){case`hidden`:t=e.tail;for(var n=null;t!==null;)t.alternate!==null&&(n=t),t=t.sibling;n===null?e.tail=null:n.sibling=null;break;case`collapsed`:n=e.tail;for(var r=null;n!==null;)n.alternate!==null&&(r=n),n=n.sibling;r===null?t||e.tail===null?e.tail=null:e.tail.sibling=null:r.sibling=null}}function W(e){var t=e.alternate!==null&&e.alternate.child===e.child,n=0,r=0;if(t)for(var i=e.child;i!==null;)n|=i.lanes|i.childLanes,r|=i.subtreeFlags&65011712,r|=i.flags&65011712,i.return=e,i=i.sibling;else for(i=e.child;i!==null;)n|=i.lanes|i.childLanes,r|=i.subtreeFlags,r|=i.flags,i.return=e,i=i.sibling;return e.subtreeFlags|=r,e.childLanes=n,t}function Rc(e,t,n){var r=t.pendingProps;switch(Ai(t),t.tag){case 16:case 15:case 0:case 11:case 7:case 8:case 12:case 9:case 14:return W(t),null;case 1:return W(t),null;case 3:return n=t.stateNode,r=null,e!==null&&(r=e.memoizedState.cache),t.memoizedState.cache!==r&&(t.flags|=2048),qi(aa),de(),n.pendingContext&&(n.context=n.pendingContext,n.pendingContext=null),(e===null||e.child===null)&&(zi(t)?Nc(t):e===null||e.memoizedState.isDehydrated&&!(t.flags&256)||(t.flags|=1024,Vi())),W(t),null;case 26:var a=t.type,o=t.memoizedState;return e===null?(Nc(t),o===null?(W(t),Pc(t,a,null,r,n)):(W(t),Fc(t,o))):o?o===e.memoizedState?(W(t),t.flags&=-16777217):(Nc(t),W(t),Fc(t,o)):(e=e.memoizedProps,e!==r&&Nc(t),W(t),Pc(t,a,e,r,n)),null;case 27:if(pe(t),n=ce.current,a=t.type,e!==null&&t.stateNode!=null)e.memoizedProps!==r&&Nc(t);else{if(!r){if(t.stateNode===null)throw Error(i(166));return W(t),null}e=oe.current,zi(t)?Li(t,e):(e=ff(a,r,n),t.stateNode=e,Nc(t))}return W(t),null;case 5:if(pe(t),a=t.type,e!==null&&t.stateNode!=null)e.memoizedProps!==r&&Nc(t);else{if(!r){if(t.stateNode===null)throw Error(i(166));return W(t),null}if(o=oe.current,zi(t))Li(t,o);else{var s=Bd(ce.current);switch(o){case 1:o=s.createElementNS(`http://www.w3.org/2000/svg`,a);break;case 2:o=s.createElementNS(`http://www.w3.org/1998/Math/MathML`,a);break;default:switch(a){case`svg`:o=s.createElementNS(`http://www.w3.org/2000/svg`,a);break;case`math`:o=s.createElementNS(`http://www.w3.org/1998/Math/MathML`,a);break;case`script`:o=s.createElement(`div`),o.innerHTML=`<script><\/script>`,o=o.removeChild(o.firstChild);break;case`select`:o=typeof r.is==`string`?s.createElement(`select`,{is:r.is}):s.createElement(`select`),r.multiple?o.multiple=!0:r.size&&(o.size=r.size);break;default:o=typeof r.is==`string`?s.createElement(a,{is:r.is}):s.createElement(a)}}o[at]=t,o[ot]=r;a:for(s=t.child;s!==null;){if(s.tag===5||s.tag===6)o.appendChild(s.stateNode);else if(s.tag!==4&&s.tag!==27&&s.child!==null){s.child.return=s,s=s.child;continue}if(s===t)break a;for(;s.sibling===null;){if(s.return===null||s.return===t)break a;s=s.return}s.sibling.return=s.return,s=s.sibling}t.stateNode=o;a:switch(Pd(o,a,r),a){case`button`:case`input`:case`select`:case`textarea`:r=!!r.autoFocus;break a;case`img`:r=!0;break a;default:r=!1}r&&Nc(t)}}return W(t),Pc(t,t.type,e===null?null:e.memoizedProps,t.pendingProps,n),null;case 6:if(e&&t.stateNode!=null)e.memoizedProps!==r&&Nc(t);else{if(typeof r!=`string`&&t.stateNode===null)throw Error(i(166));if(e=ce.current,zi(t)){if(e=t.stateNode,n=t.memoizedProps,r=null,a=Mi,a!==null)switch(a.tag){case 27:case 5:r=a.memoizedProps}e[at]=t,e=!!(e.nodeValue===n||r!==null&&!0===r.suppressHydrationWarning||Md(e.nodeValue,n)),e||Ii(t,!0)}else e=Bd(e).createTextNode(r),e[at]=t,t.stateNode=e}return W(t),null;case 31:if(n=t.memoizedState,e===null||e.memoizedState!==null){if(r=zi(t),n!==null){if(e===null){if(!r)throw Error(i(318));if(e=t.memoizedState,e=e===null?null:e.dehydrated,!e)throw Error(i(557));e[at]=t}else Bi(),!(t.flags&128)&&(t.memoizedState=null),t.flags|=4;W(t),e=!1}else n=Vi(),e!==null&&e.memoizedState!==null&&(e.memoizedState.hydrationErrors=n),e=!0;if(!e)return t.flags&256?(so(t),t):(so(t),null);if(t.flags&128)throw Error(i(558))}return W(t),null;case 13:if(r=t.memoizedState,e===null||e.memoizedState!==null&&e.memoizedState.dehydrated!==null){if(a=zi(t),r!==null&&r.dehydrated!==null){if(e===null){if(!a)throw Error(i(318));if(a=t.memoizedState,a=a===null?null:a.dehydrated,!a)throw Error(i(317));a[at]=t}else Bi(),!(t.flags&128)&&(t.memoizedState=null),t.flags|=4;W(t),a=!1}else a=Vi(),e!==null&&e.memoizedState!==null&&(e.memoizedState.hydrationErrors=a),a=!0;if(!a)return t.flags&256?(so(t),t):(so(t),null)}return so(t),t.flags&128?(t.lanes=n,t):(n=r!==null,e=e!==null&&e.memoizedState!==null,n&&(r=t.child,a=null,r.alternate!==null&&r.alternate.memoizedState!==null&&r.alternate.memoizedState.cachePool!==null&&(a=r.alternate.memoizedState.cachePool.pool),o=null,r.memoizedState!==null&&r.memoizedState.cachePool!==null&&(o=r.memoizedState.cachePool.pool),o!==a&&(r.flags|=2048)),n!==e&&n&&(t.child.flags|=8192),Ic(t,t.updateQueue),W(t),null);case 4:return de(),e===null&&Sd(t.stateNode.containerInfo),W(t),null;case 10:return qi(t.type),W(t),null;case 19:if(I(co),r=t.memoizedState,r===null)return W(t),null;if(a=(t.flags&128)!=0,o=r.rendering,o===null)if(a)Lc(r,!1);else{if(Wl!==0||e!==null&&e.flags&128)for(e=t.child;e!==null;){if(o=lo(e),o!==null){for(t.flags|=128,Lc(r,!1),e=o.updateQueue,t.updateQueue=e,Ic(t,e),t.subtreeFlags=0,e=n,n=t.child;n!==null;)ui(n,e),n=n.sibling;return L(co,co.current&1|2),V&&Di(t,r.treeForkCount),t.child}e=e.sibling}r.tail!==null&&Te()>tu&&(t.flags|=128,a=!0,Lc(r,!1),t.lanes=4194304)}else{if(!a)if(e=lo(o),e!==null){if(t.flags|=128,a=!0,e=e.updateQueue,t.updateQueue=e,Ic(t,e),Lc(r,!0),r.tail===null&&r.tailMode===`hidden`&&!o.alternate&&!V)return W(t),null}else 2*Te()-r.renderingStartTime>tu&&n!==536870912&&(t.flags|=128,a=!0,Lc(r,!1),t.lanes=4194304);r.isBackwards?(o.sibling=t.child,t.child=o):(e=r.last,e===null?t.child=o:e.sibling=o,r.last=o)}return r.tail===null?(W(t),null):(e=r.tail,r.rendering=e,r.tail=e.sibling,r.renderingStartTime=Te(),e.sibling=null,n=co.current,L(co,a?n&1|2:n&1),V&&Di(t,r.treeForkCount),e);case 22:case 23:return so(t),eo(),r=t.memoizedState!==null,e===null?r&&(t.flags|=8192):e.memoizedState!==null!==r&&(t.flags|=8192),r?n&536870912&&!(t.flags&128)&&(W(t),t.subtreeFlags&6&&(t.flags|=8192)):W(t),n=t.updateQueue,n!==null&&Ic(t,n.retryQueue),n=null,e!==null&&e.memoizedState!==null&&e.memoizedState.cachePool!==null&&(n=e.memoizedState.cachePool.pool),r=null,t.memoizedState!==null&&t.memoizedState.cachePool!==null&&(r=t.memoizedState.cachePool.pool),r!==n&&(t.flags|=2048),e!==null&&I(ga),null;case 24:return n=null,e!==null&&(n=e.memoizedState.cache),t.memoizedState.cache!==n&&(t.flags|=2048),qi(aa),W(t),null;case 25:return null;case 30:return null}throw Error(i(156,t.tag))}function zc(e,t){switch(Ai(t),t.tag){case 1:return e=t.flags,e&65536?(t.flags=e&-65537|128,t):null;case 3:return qi(aa),de(),e=t.flags,e&65536&&!(e&128)?(t.flags=e&-65537|128,t):null;case 26:case 27:case 5:return pe(t),null;case 31:if(t.memoizedState!==null){if(so(t),t.alternate===null)throw Error(i(340));Bi()}return e=t.flags,e&65536?(t.flags=e&-65537|128,t):null;case 13:if(so(t),e=t.memoizedState,e!==null&&e.dehydrated!==null){if(t.alternate===null)throw Error(i(340));Bi()}return e=t.flags,e&65536?(t.flags=e&-65537|128,t):null;case 19:return I(co),null;case 4:return de(),null;case 10:return qi(t.type),null;case 22:case 23:return so(t),eo(),e!==null&&I(ga),e=t.flags,e&65536?(t.flags=e&-65537|128,t):null;case 24:return qi(aa),null;case 25:return null;default:return null}}function Bc(e,t){switch(Ai(t),t.tag){case 3:qi(aa),de();break;case 26:case 27:case 5:pe(t);break;case 4:de();break;case 31:t.memoizedState!==null&&so(t);break;case 13:so(t);break;case 19:I(co);break;case 10:qi(t.type);break;case 22:case 23:so(t),eo(),e!==null&&I(ga);break;case 24:qi(aa)}}function Vc(e,t){try{var n=t.updateQueue,r=n===null?null:n.lastEffect;if(r!==null){var i=r.next;n=i;do{if((n.tag&e)===e){r=void 0;var a=n.create,o=n.inst;r=a(),o.destroy=r}n=n.next}while(n!==i)}}catch(e){Z(t,t.return,e)}}function Hc(e,t,n){try{var r=t.updateQueue,i=r===null?null:r.lastEffect;if(i!==null){var a=i.next;r=a;do{if((r.tag&e)===e){var o=r.inst,s=o.destroy;if(s!==void 0){o.destroy=void 0,i=t;var c=n,l=s;try{l()}catch(e){Z(i,c,e)}}}r=r.next}while(r!==a)}}catch(e){Z(t,t.return,e)}}function Uc(e){var t=e.updateQueue;if(t!==null){var n=e.stateNode;try{Ya(t,n)}catch(t){Z(e,e.return,t)}}}function Wc(e,t,n){n.props=Ks(e.type,e.memoizedProps),n.state=e.memoizedState;try{n.componentWillUnmount()}catch(n){Z(e,t,n)}}function Gc(e,t){try{var n=e.ref;if(n!==null){switch(e.tag){case 26:case 27:case 5:var r=e.stateNode;break;case 30:r=e.stateNode;break;default:r=e.stateNode}typeof n==`function`?e.refCleanup=n(r):n.current=r}}catch(n){Z(e,t,n)}}function Kc(e,t){var n=e.ref,r=e.refCleanup;if(n!==null)if(typeof r==`function`)try{r()}catch(n){Z(e,t,n)}finally{e.refCleanup=null,e=e.alternate,e!=null&&(e.refCleanup=null)}else if(typeof n==`function`)try{n(null)}catch(n){Z(e,t,n)}else n.current=null}function qc(e){var t=e.type,n=e.memoizedProps,r=e.stateNode;try{a:switch(t){case`button`:case`input`:case`select`:case`textarea`:n.autoFocus&&r.focus();break a;case`img`:n.src?r.src=n.src:n.srcSet&&(r.srcset=n.srcSet)}}catch(t){Z(e,e.return,t)}}function Jc(e,t,n){try{var r=e.stateNode;Fd(r,e.type,n,t),r[ot]=t}catch(t){Z(e,e.return,t)}}function Yc(e){return e.tag===5||e.tag===3||e.tag===26||e.tag===27&&Zd(e.type)||e.tag===4}function Xc(e){a:for(;;){for(;e.sibling===null;){if(e.return===null||Yc(e.return))return null;e=e.return}for(e.sibling.return=e.return,e=e.sibling;e.tag!==5&&e.tag!==6&&e.tag!==18;){if(e.tag===27&&Zd(e.type)||e.flags&2||e.child===null||e.tag===4)continue a;e.child.return=e,e=e.child}if(!(e.flags&2))return e.stateNode}}function Zc(e,t,n){var r=e.tag;if(r===5||r===6)e=e.stateNode,t?(n.nodeType===9?n.body:n.nodeName===`HTML`?n.ownerDocument.body:n).insertBefore(e,t):(t=n.nodeType===9?n.body:n.nodeName===`HTML`?n.ownerDocument.body:n,t.appendChild(e),n=n._reactRootContainer,n!=null||t.onclick!==null||(t.onclick=Qt));else if(r!==4&&(r===27&&Zd(e.type)&&(n=e.stateNode,t=null),e=e.child,e!==null))for(Zc(e,t,n),e=e.sibling;e!==null;)Zc(e,t,n),e=e.sibling}function Qc(e,t,n){var r=e.tag;if(r===5||r===6)e=e.stateNode,t?n.insertBefore(e,t):n.appendChild(e);else if(r!==4&&(r===27&&Zd(e.type)&&(n=e.stateNode),e=e.child,e!==null))for(Qc(e,t,n),e=e.sibling;e!==null;)Qc(e,t,n),e=e.sibling}function $c(e){var t=e.stateNode,n=e.memoizedProps;try{for(var r=e.type,i=t.attributes;i.length;)t.removeAttributeNode(i[0]);Pd(t,r,n),t[at]=e,t[ot]=n}catch(t){Z(e,e.return,t)}}var el=!1,tl=!1,nl=!1,rl=typeof WeakSet==`function`?WeakSet:Set,il=null;function al(e,t){if(e=e.containerInfo,Rd=sp,e=Er(e),Dr(e)){if(`selectionStart`in e)var n={start:e.selectionStart,end:e.selectionEnd};else a:{n=(n=e.ownerDocument)&&n.defaultView||window;var r=n.getSelection&&n.getSelection();if(r&&r.rangeCount!==0){n=r.anchorNode;var a=r.anchorOffset,o=r.focusNode;r=r.focusOffset;try{n.nodeType,o.nodeType}catch{n=null;break a}var s=0,c=-1,l=-1,u=0,d=0,f=e,p=null;b:for(;;){for(var m;f!==n||a!==0&&f.nodeType!==3||(c=s+a),f!==o||r!==0&&f.nodeType!==3||(l=s+r),f.nodeType===3&&(s+=f.nodeValue.length),(m=f.firstChild)!==null;)p=f,f=m;for(;;){if(f===e)break b;if(p===n&&++u===a&&(c=s),p===o&&++d===r&&(l=s),(m=f.nextSibling)!==null)break;f=p,p=f.parentNode}f=m}n=c===-1||l===-1?null:{start:c,end:l}}else n=null}n||={start:0,end:0}}else n=null;for(zd={focusedElem:e,selectionRange:n},sp=!1,il=t;il!==null;)if(t=il,e=t.child,t.subtreeFlags&1028&&e!==null)e.return=t,il=e;else for(;il!==null;){switch(t=il,o=t.alternate,e=t.flags,t.tag){case 0:if(e&4&&(e=t.updateQueue,e=e===null?null:e.events,e!==null))for(n=0;n<e.length;n++)a=e[n],a.ref.impl=a.nextImpl;break;case 11:case 15:break;case 1:if(e&1024&&o!==null){e=void 0,n=t,a=o.memoizedProps,o=o.memoizedState,r=n.stateNode;try{var h=Ks(n.type,a);e=r.getSnapshotBeforeUpdate(h,o),r.__reactInternalSnapshotBeforeUpdate=e}catch(e){Z(n,n.return,e)}}break;case 3:if(e&1024){if(e=t.stateNode.containerInfo,n=e.nodeType,n===9)ef(e);else if(n===1)switch(e.nodeName){case`HEAD`:case`HTML`:case`BODY`:ef(e);break;default:e.textContent=``}}break;case 5:case 26:case 27:case 6:case 4:case 17:break;default:if(e&1024)throw Error(i(163))}if(e=t.sibling,e!==null){e.return=t.return,il=e;break}il=t.return}}function ol(e,t,n){var r=n.flags;switch(n.tag){case 0:case 11:case 15:bl(e,n),r&4&&Vc(5,n);break;case 1:if(bl(e,n),r&4)if(e=n.stateNode,t===null)try{e.componentDidMount()}catch(e){Z(n,n.return,e)}else{var i=Ks(n.type,t.memoizedProps);t=t.memoizedState;try{e.componentDidUpdate(i,t,e.__reactInternalSnapshotBeforeUpdate)}catch(e){Z(n,n.return,e)}}r&64&&Uc(n),r&512&&Gc(n,n.return);break;case 3:if(bl(e,n),r&64&&(e=n.updateQueue,e!==null)){if(t=null,n.child!==null)switch(n.child.tag){case 27:case 5:t=n.child.stateNode;break;case 1:t=n.child.stateNode}try{Ya(e,t)}catch(e){Z(n,n.return,e)}}break;case 27:t===null&&r&4&&$c(n);case 26:case 5:bl(e,n),t===null&&r&4&&qc(n),r&512&&Gc(n,n.return);break;case 12:bl(e,n);break;case 31:bl(e,n),r&4&&dl(e,n);break;case 13:bl(e,n),r&4&&fl(e,n),r&64&&(e=n.memoizedState,e!==null&&(e=e.dehydrated,e!==null&&(n=Ju.bind(null,n),sf(e,n))));break;case 22:if(r=n.memoizedState!==null||el,!r){t=t!==null&&t.memoizedState!==null||tl,i=el;var a=tl;el=r,(tl=t)&&!a?Sl(e,n,(n.subtreeFlags&8772)!=0):bl(e,n),el=i,tl=a}break;case 30:break;default:bl(e,n)}}function sl(e){var t=e.alternate;t!==null&&(e.alternate=null,sl(t)),e.child=null,e.deletions=null,e.sibling=null,e.tag===5&&(t=e.stateNode,t!==null&&pt(t)),e.stateNode=null,e.return=null,e.dependencies=null,e.memoizedProps=null,e.memoizedState=null,e.pendingProps=null,e.stateNode=null,e.updateQueue=null}var G=null,cl=!1;function ll(e,t,n){for(n=n.child;n!==null;)ul(e,t,n),n=n.sibling}function ul(e,t,n){if(Fe&&typeof Fe.onCommitFiberUnmount==`function`)try{Fe.onCommitFiberUnmount(Pe,n)}catch{}switch(n.tag){case 26:tl||Kc(n,t),ll(e,t,n),n.memoizedState?n.memoizedState.count--:n.stateNode&&(n=n.stateNode,n.parentNode.removeChild(n));break;case 27:tl||Kc(n,t);var r=G,i=cl;Zd(n.type)&&(G=n.stateNode,cl=!1),ll(e,t,n),pf(n.stateNode),G=r,cl=i;break;case 5:tl||Kc(n,t);case 6:if(r=G,i=cl,G=null,ll(e,t,n),G=r,cl=i,G!==null)if(cl)try{(G.nodeType===9?G.body:G.nodeName===`HTML`?G.ownerDocument.body:G).removeChild(n.stateNode)}catch(e){Z(n,t,e)}else try{G.removeChild(n.stateNode)}catch(e){Z(n,t,e)}break;case 18:G!==null&&(cl?(e=G,Qd(e.nodeType===9?e.body:e.nodeName===`HTML`?e.ownerDocument.body:e,n.stateNode),Np(e)):Qd(G,n.stateNode));break;case 4:r=G,i=cl,G=n.stateNode.containerInfo,cl=!0,ll(e,t,n),G=r,cl=i;break;case 0:case 11:case 14:case 15:Hc(2,n,t),tl||Hc(4,n,t),ll(e,t,n);break;case 1:tl||(Kc(n,t),r=n.stateNode,typeof r.componentWillUnmount==`function`&&Wc(n,t,r)),ll(e,t,n);break;case 21:ll(e,t,n);break;case 22:tl=(r=tl)||n.memoizedState!==null,ll(e,t,n),tl=r;break;default:ll(e,t,n)}}function dl(e,t){if(t.memoizedState===null&&(e=t.alternate,e!==null&&(e=e.memoizedState,e!==null))){e=e.dehydrated;try{Np(e)}catch(e){Z(t,t.return,e)}}}function fl(e,t){if(t.memoizedState===null&&(e=t.alternate,e!==null&&(e=e.memoizedState,e!==null&&(e=e.dehydrated,e!==null))))try{Np(e)}catch(e){Z(t,t.return,e)}}function pl(e){switch(e.tag){case 31:case 13:case 19:var t=e.stateNode;return t===null&&(t=e.stateNode=new rl),t;case 22:return e=e.stateNode,t=e._retryCache,t===null&&(t=e._retryCache=new rl),t;default:throw Error(i(435,e.tag))}}function ml(e,t){var n=pl(e);t.forEach(function(t){if(!n.has(t)){n.add(t);var r=Yu.bind(null,e,t);t.then(r,r)}})}function hl(e,t){var n=t.deletions;if(n!==null)for(var r=0;r<n.length;r++){var a=n[r],o=e,s=t,c=s;a:for(;c!==null;){switch(c.tag){case 27:if(Zd(c.type)){G=c.stateNode,cl=!1;break a}break;case 5:G=c.stateNode,cl=!1;break a;case 3:case 4:G=c.stateNode.containerInfo,cl=!0;break a}c=c.return}if(G===null)throw Error(i(160));ul(o,s,a),G=null,cl=!1,o=a.alternate,o!==null&&(o.return=null),a.return=null}if(t.subtreeFlags&13886)for(t=t.child;t!==null;)_l(t,e),t=t.sibling}var gl=null;function _l(e,t){var n=e.alternate,r=e.flags;switch(e.tag){case 0:case 11:case 14:case 15:hl(t,e),vl(e),r&4&&(Hc(3,e,e.return),Vc(3,e),Hc(5,e,e.return));break;case 1:hl(t,e),vl(e),r&512&&(tl||n===null||Kc(n,n.return)),r&64&&el&&(e=e.updateQueue,e!==null&&(r=e.callbacks,r!==null&&(n=e.shared.hiddenCallbacks,e.shared.hiddenCallbacks=n===null?r:n.concat(r))));break;case 26:var a=gl;if(hl(t,e),vl(e),r&512&&(tl||n===null||Kc(n,n.return)),r&4){var o=n===null?null:n.memoizedState;if(r=e.memoizedState,n===null)if(r===null)if(e.stateNode===null){a:{r=e.type,n=e.memoizedProps,a=a.ownerDocument||a;b:switch(r){case`title`:o=a.getElementsByTagName(`title`)[0],(!o||o[ft]||o[at]||o.namespaceURI===`http://www.w3.org/2000/svg`||o.hasAttribute(`itemprop`))&&(o=a.createElement(r),a.head.insertBefore(o,a.querySelector(`head > title`))),Pd(o,r,n),o[at]=e,vt(o),r=o;break a;case`link`:var s=Vf(`link`,`href`,a).get(r+(n.href||``));if(s){for(var c=0;c<s.length;c++)if(o=s[c],o.getAttribute(`href`)===(n.href==null||n.href===``?null:n.href)&&o.getAttribute(`rel`)===(n.rel==null?null:n.rel)&&o.getAttribute(`title`)===(n.title==null?null:n.title)&&o.getAttribute(`crossorigin`)===(n.crossOrigin==null?null:n.crossOrigin)){s.splice(c,1);break b}}o=a.createElement(r),Pd(o,r,n),a.head.appendChild(o);break;case`meta`:if(s=Vf(`meta`,`content`,a).get(r+(n.content||``))){for(c=0;c<s.length;c++)if(o=s[c],o.getAttribute(`content`)===(n.content==null?null:``+n.content)&&o.getAttribute(`name`)===(n.name==null?null:n.name)&&o.getAttribute(`property`)===(n.property==null?null:n.property)&&o.getAttribute(`http-equiv`)===(n.httpEquiv==null?null:n.httpEquiv)&&o.getAttribute(`charset`)===(n.charSet==null?null:n.charSet)){s.splice(c,1);break b}}o=a.createElement(r),Pd(o,r,n),a.head.appendChild(o);break;default:throw Error(i(468,r))}o[at]=e,vt(o),r=o}e.stateNode=r}else Hf(a,e.type,e.stateNode);else e.stateNode=If(a,r,e.memoizedProps);else o===r?r===null&&e.stateNode!==null&&Jc(e,e.memoizedProps,n.memoizedProps):(o===null?n.stateNode!==null&&(n=n.stateNode,n.parentNode.removeChild(n)):o.count--,r===null?Hf(a,e.type,e.stateNode):If(a,r,e.memoizedProps))}break;case 27:hl(t,e),vl(e),r&512&&(tl||n===null||Kc(n,n.return)),n!==null&&r&4&&Jc(e,e.memoizedProps,n.memoizedProps);break;case 5:if(hl(t,e),vl(e),r&512&&(tl||n===null||Kc(n,n.return)),e.flags&32){a=e.stateNode;try{Wt(a,``)}catch(t){Z(e,e.return,t)}}r&4&&e.stateNode!=null&&(a=e.memoizedProps,Jc(e,a,n===null?a:n.memoizedProps)),r&1024&&(nl=!0);break;case 6:if(hl(t,e),vl(e),r&4){if(e.stateNode===null)throw Error(i(162));r=e.memoizedProps,n=e.stateNode;try{n.nodeValue=r}catch(t){Z(e,e.return,t)}}break;case 3:if(Bf=null,a=gl,gl=gf(t.containerInfo),hl(t,e),gl=a,vl(e),r&4&&n!==null&&n.memoizedState.isDehydrated)try{Np(t.containerInfo)}catch(t){Z(e,e.return,t)}nl&&(nl=!1,yl(e));break;case 4:r=gl,gl=gf(e.stateNode.containerInfo),hl(t,e),vl(e),gl=r;break;case 12:hl(t,e),vl(e);break;case 31:hl(t,e),vl(e),r&4&&(r=e.updateQueue,r!==null&&(e.updateQueue=null,ml(e,r)));break;case 13:hl(t,e),vl(e),e.child.flags&8192&&e.memoizedState!==null!=(n!==null&&n.memoizedState!==null)&&($l=Te()),r&4&&(r=e.updateQueue,r!==null&&(e.updateQueue=null,ml(e,r)));break;case 22:a=e.memoizedState!==null;var l=n!==null&&n.memoizedState!==null,u=el,d=tl;if(el=u||a,tl=d||l,hl(t,e),tl=d,el=u,vl(e),r&8192)a:for(t=e.stateNode,t._visibility=a?t._visibility&-2:t._visibility|1,a&&(n===null||l||el||tl||xl(e)),n=null,t=e;;){if(t.tag===5||t.tag===26){if(n===null){l=n=t;try{if(o=l.stateNode,a)s=o.style,typeof s.setProperty==`function`?s.setProperty(`display`,`none`,`important`):s.display=`none`;else{c=l.stateNode;var f=l.memoizedProps.style,p=f!=null&&f.hasOwnProperty(`display`)?f.display:null;c.style.display=p==null||typeof p==`boolean`?``:(``+p).trim()}}catch(e){Z(l,l.return,e)}}}else if(t.tag===6){if(n===null){l=t;try{l.stateNode.nodeValue=a?``:l.memoizedProps}catch(e){Z(l,l.return,e)}}}else if(t.tag===18){if(n===null){l=t;try{var m=l.stateNode;a?$d(m,!0):$d(l.stateNode,!1)}catch(e){Z(l,l.return,e)}}}else if((t.tag!==22&&t.tag!==23||t.memoizedState===null||t===e)&&t.child!==null){t.child.return=t,t=t.child;continue}if(t===e)break a;for(;t.sibling===null;){if(t.return===null||t.return===e)break a;n===t&&(n=null),t=t.return}n===t&&(n=null),t.sibling.return=t.return,t=t.sibling}r&4&&(r=e.updateQueue,r!==null&&(n=r.retryQueue,n!==null&&(r.retryQueue=null,ml(e,n))));break;case 19:hl(t,e),vl(e),r&4&&(r=e.updateQueue,r!==null&&(e.updateQueue=null,ml(e,r)));break;case 30:break;case 21:break;default:hl(t,e),vl(e)}}function vl(e){var t=e.flags;if(t&2){try{for(var n,r=e.return;r!==null;){if(Yc(r)){n=r;break}r=r.return}if(n==null)throw Error(i(160));switch(n.tag){case 27:var a=n.stateNode;Qc(e,Xc(e),a);break;case 5:var o=n.stateNode;n.flags&32&&(Wt(o,``),n.flags&=-33),Qc(e,Xc(e),o);break;case 3:case 4:var s=n.stateNode.containerInfo;Zc(e,Xc(e),s);break;default:throw Error(i(161))}}catch(t){Z(e,e.return,t)}e.flags&=-3}t&4096&&(e.flags&=-4097)}function yl(e){if(e.subtreeFlags&1024)for(e=e.child;e!==null;){var t=e;yl(t),t.tag===5&&t.flags&1024&&t.stateNode.reset(),e=e.sibling}}function bl(e,t){if(t.subtreeFlags&8772)for(t=t.child;t!==null;)ol(e,t.alternate,t),t=t.sibling}function xl(e){for(e=e.child;e!==null;){var t=e;switch(t.tag){case 0:case 11:case 14:case 15:Hc(4,t,t.return),xl(t);break;case 1:Kc(t,t.return);var n=t.stateNode;typeof n.componentWillUnmount==`function`&&Wc(t,t.return,n),xl(t);break;case 27:pf(t.stateNode);case 26:case 5:Kc(t,t.return),xl(t);break;case 22:t.memoizedState===null&&xl(t);break;case 30:xl(t);break;default:xl(t)}e=e.sibling}}function Sl(e,t,n){for(n&&=(t.subtreeFlags&8772)!=0,t=t.child;t!==null;){var r=t.alternate,i=e,a=t,o=a.flags;switch(a.tag){case 0:case 11:case 15:Sl(i,a,n),Vc(4,a);break;case 1:if(Sl(i,a,n),r=a,i=r.stateNode,typeof i.componentDidMount==`function`)try{i.componentDidMount()}catch(e){Z(r,r.return,e)}if(r=a,i=r.updateQueue,i!==null){var s=r.stateNode;try{var c=i.shared.hiddenCallbacks;if(c!==null)for(i.shared.hiddenCallbacks=null,i=0;i<c.length;i++)Ja(c[i],s)}catch(e){Z(r,r.return,e)}}n&&o&64&&Uc(a),Gc(a,a.return);break;case 27:$c(a);case 26:case 5:Sl(i,a,n),n&&r===null&&o&4&&qc(a),Gc(a,a.return);break;case 12:Sl(i,a,n);break;case 31:Sl(i,a,n),n&&o&4&&dl(i,a);break;case 13:Sl(i,a,n),n&&o&4&&fl(i,a);break;case 22:a.memoizedState===null&&Sl(i,a,n),Gc(a,a.return);break;case 30:break;default:Sl(i,a,n)}t=t.sibling}}function Cl(e,t){var n=null;e!==null&&e.memoizedState!==null&&e.memoizedState.cachePool!==null&&(n=e.memoizedState.cachePool.pool),e=null,t.memoizedState!==null&&t.memoizedState.cachePool!==null&&(e=t.memoizedState.cachePool.pool),e!==n&&(e!=null&&e.refCount++,n!=null&&sa(n))}function wl(e,t){e=null,t.alternate!==null&&(e=t.alternate.memoizedState.cache),t=t.memoizedState.cache,t!==e&&(t.refCount++,e!=null&&sa(e))}function Tl(e,t,n,r){if(t.subtreeFlags&10256)for(t=t.child;t!==null;)El(e,t,n,r),t=t.sibling}function El(e,t,n,r){var i=t.flags;switch(t.tag){case 0:case 11:case 15:Tl(e,t,n,r),i&2048&&Vc(9,t);break;case 1:Tl(e,t,n,r);break;case 3:Tl(e,t,n,r),i&2048&&(e=null,t.alternate!==null&&(e=t.alternate.memoizedState.cache),t=t.memoizedState.cache,t!==e&&(t.refCount++,e!=null&&sa(e)));break;case 12:if(i&2048){Tl(e,t,n,r),e=t.stateNode;try{var a=t.memoizedProps,o=a.id,s=a.onPostCommit;typeof s==`function`&&s(o,t.alternate===null?`mount`:`update`,e.passiveEffectDuration,-0)}catch(e){Z(t,t.return,e)}}else Tl(e,t,n,r);break;case 31:Tl(e,t,n,r);break;case 13:Tl(e,t,n,r);break;case 23:break;case 22:a=t.stateNode,o=t.alternate,t.memoizedState===null?a._visibility&2?Tl(e,t,n,r):(a._visibility|=2,Dl(e,t,n,r,(t.subtreeFlags&10256)!=0||!1)):a._visibility&2?Tl(e,t,n,r):Ol(e,t),i&2048&&Cl(o,t);break;case 24:Tl(e,t,n,r),i&2048&&wl(t.alternate,t);break;default:Tl(e,t,n,r)}}function Dl(e,t,n,r,i){for(i&&=(t.subtreeFlags&10256)!=0||!1,t=t.child;t!==null;){var a=e,o=t,s=n,c=r,l=o.flags;switch(o.tag){case 0:case 11:case 15:Dl(a,o,s,c,i),Vc(8,o);break;case 23:break;case 22:var u=o.stateNode;o.memoizedState===null?(u._visibility|=2,Dl(a,o,s,c,i)):u._visibility&2?Dl(a,o,s,c,i):Ol(a,o),i&&l&2048&&Cl(o.alternate,o);break;case 24:Dl(a,o,s,c,i),i&&l&2048&&wl(o.alternate,o);break;default:Dl(a,o,s,c,i)}t=t.sibling}}function Ol(e,t){if(t.subtreeFlags&10256)for(t=t.child;t!==null;){var n=e,r=t,i=r.flags;switch(r.tag){case 22:Ol(n,r),i&2048&&Cl(r.alternate,r);break;case 24:Ol(n,r),i&2048&&wl(r.alternate,r);break;default:Ol(n,r)}t=t.sibling}}var kl=8192;function Al(e,t,n){if(e.subtreeFlags&kl)for(e=e.child;e!==null;)jl(e,t,n),e=e.sibling}function jl(e,t,n){switch(e.tag){case 26:Al(e,t,n),e.flags&kl&&e.memoizedState!==null&&Gf(n,gl,e.memoizedState,e.memoizedProps);break;case 5:Al(e,t,n);break;case 3:case 4:var r=gl;gl=gf(e.stateNode.containerInfo),Al(e,t,n),gl=r;break;case 22:e.memoizedState===null&&(r=e.alternate,r!==null&&r.memoizedState!==null?(r=kl,kl=16777216,Al(e,t,n),kl=r):Al(e,t,n));break;default:Al(e,t,n)}}function Ml(e){var t=e.alternate;if(t!==null&&(e=t.child,e!==null)){t.child=null;do t=e.sibling,e.sibling=null,e=t;while(e!==null)}}function Nl(e){var t=e.deletions;if(e.flags&16){if(t!==null)for(var n=0;n<t.length;n++){var r=t[n];il=r,Il(r,e)}Ml(e)}if(e.subtreeFlags&10256)for(e=e.child;e!==null;)Pl(e),e=e.sibling}function Pl(e){switch(e.tag){case 0:case 11:case 15:Nl(e),e.flags&2048&&Hc(9,e,e.return);break;case 3:Nl(e);break;case 12:Nl(e);break;case 22:var t=e.stateNode;e.memoizedState!==null&&t._visibility&2&&(e.return===null||e.return.tag!==13)?(t._visibility&=-3,Fl(e)):Nl(e);break;default:Nl(e)}}function Fl(e){var t=e.deletions;if(e.flags&16){if(t!==null)for(var n=0;n<t.length;n++){var r=t[n];il=r,Il(r,e)}Ml(e)}for(e=e.child;e!==null;){switch(t=e,t.tag){case 0:case 11:case 15:Hc(8,t,t.return),Fl(t);break;case 22:n=t.stateNode,n._visibility&2&&(n._visibility&=-3,Fl(t));break;default:Fl(t)}e=e.sibling}}function Il(e,t){for(;il!==null;){var n=il;switch(n.tag){case 0:case 11:case 15:Hc(8,n,t);break;case 23:case 22:if(n.memoizedState!==null&&n.memoizedState.cachePool!==null){var r=n.memoizedState.cachePool.pool;r!=null&&r.refCount++}break;case 24:sa(n.memoizedState.cache)}if(r=n.child,r!==null)r.return=n,il=r;else a:for(n=e;il!==null;){r=il;var i=r.sibling,a=r.return;if(sl(r),r===n){il=null;break a}if(i!==null){i.return=a,il=i;break a}il=a}}}var Ll={getCacheForType:function(e){var t=$i(aa),n=t.data.get(e);return n===void 0&&(n=e(),t.data.set(e,n)),n},cacheSignal:function(){return $i(aa).controller.signal}},Rl=typeof WeakMap==`function`?WeakMap:Map,K=0,q=null,J=null,Y=0,X=0,zl=null,Bl=!1,Vl=!1,Hl=!1,Ul=0,Wl=0,Gl=0,Kl=0,ql=0,Jl=0,Yl=0,Xl=null,Zl=null,Ql=!1,$l=0,eu=0,tu=1/0,nu=null,ru=null,iu=0,au=null,ou=null,su=0,cu=0,lu=null,uu=null,du=0,fu=null;function pu(){return K&2&&Y!==0?Y&-Y:P.T===null?nt():dd()}function mu(){if(Jl===0)if(!(Y&536870912)||V){var e=He;He<<=1,!(He&3932160)&&(He=262144),Jl=e}else Jl=536870912;return e=to.current,e!==null&&(e.flags|=32),Jl}function hu(e,t,n){(e===q&&(X===2||X===9)||e.cancelPendingCommit!==null)&&(Su(e,0),yu(e,Y,Jl,!1)),Xe(e,n),(!(K&2)||e!==q)&&(e===q&&(!(K&2)&&(Kl|=n),Wl===4&&yu(e,Y,Jl,!1)),rd(e))}function gu(e,t,n){if(K&6)throw Error(i(327));var r=!n&&(t&127)==0&&(t&e.expiredLanes)===0||Ke(e,t),a=r?Au(e,t):Ou(e,t,!0),o=r;do{if(a===0){Vl&&!r&&yu(e,t,0,!1);break}else{if(n=e.current.alternate,o&&!vu(n)){a=Ou(e,t,!1),o=!1;continue}if(a===2){if(o=t,e.errorRecoveryDisabledLanes&o)var s=0;else s=e.pendingLanes&-536870913,s=s===0?s&536870912?536870912:0:s;if(s!==0){t=s;a:{var c=e;a=Xl;var l=c.current.memoizedState.isDehydrated;if(l&&(Su(c,s).flags|=256),s=Ou(c,s,!1),s!==2){if(Hl&&!l){c.errorRecoveryDisabledLanes|=o,Kl|=o,a=4;break a}o=Zl,Zl=a,o!==null&&(Zl===null?Zl=o:Zl.push.apply(Zl,o))}a=s}if(o=!1,a!==2)continue}}if(a===1){Su(e,0),yu(e,t,0,!0);break}a:{switch(r=e,o=a,o){case 0:case 1:throw Error(i(345));case 4:if((t&4194048)!==t)break;case 6:yu(r,t,Jl,!Bl);break a;case 2:Zl=null;break;case 3:case 5:break;default:throw Error(i(329))}if((t&62914560)===t&&(a=$l+300-Te(),10<a)){if(yu(r,t,Jl,!Bl),Ge(r,0,!0)!==0)break a;su=t,r.timeoutHandle=Kd(_u.bind(null,r,n,Zl,nu,Ql,t,Jl,Kl,Yl,Bl,o,`Throttled`,-0,0),a);break a}_u(r,n,Zl,nu,Ql,t,Jl,Kl,Yl,Bl,o,null,-0,0)}}break}while(1);rd(e)}function _u(e,t,n,r,i,a,o,s,c,l,u,d,f,p){if(e.timeoutHandle=-1,d=t.subtreeFlags,d&8192||(d&16785408)==16785408){d={stylesheets:null,count:0,imgCount:0,imgBytes:0,suspenseyImages:[],waitingForImages:!0,waitingForViewTransition:!1,unsuspend:Qt},jl(t,a,d);var m=(a&62914560)===a?$l-Te():(a&4194048)===a?eu-Te():0;if(m=qf(d,m),m!==null){su=a,e.cancelPendingCommit=m(Lu.bind(null,e,t,a,n,r,i,o,s,c,u,d,null,f,p)),yu(e,a,o,!l);return}}Lu(e,t,a,n,r,i,o,s,c)}function vu(e){for(var t=e;;){var n=t.tag;if((n===0||n===11||n===15)&&t.flags&16384&&(n=t.updateQueue,n!==null&&(n=n.stores,n!==null)))for(var r=0;r<n.length;r++){var i=n[r],a=i.getSnapshot;i=i.value;try{if(!xr(a(),i))return!1}catch{return!1}}if(n=t.child,t.subtreeFlags&16384&&n!==null)n.return=t,t=n;else{if(t===e)break;for(;t.sibling===null;){if(t.return===null||t.return===e)return!0;t=t.return}t.sibling.return=t.return,t=t.sibling}}return!0}function yu(e,t,n,r){t&=~ql,t&=~Kl,e.suspendedLanes|=t,e.pingedLanes&=~t,r&&(e.warmLanes|=t),r=e.expirationTimes;for(var i=t;0<i;){var a=31-Le(i),o=1<<a;r[a]=-1,i&=~o}n!==0&&Qe(e,n,t)}function bu(){return K&6?!0:(id(0,!1),!1)}function xu(){if(J!==null){if(X===0)var e=J.return;else e=J,Gi=Wi=null,Oo(e),Aa=null,ja=0,e=J;for(;e!==null;)Bc(e.alternate,e),e=e.return;J=null}}function Su(e,t){var n=e.timeoutHandle;n!==-1&&(e.timeoutHandle=-1,qd(n)),n=e.cancelPendingCommit,n!==null&&(e.cancelPendingCommit=null,n()),su=0,xu(),q=e,J=n=li(e.current,null),Y=t,X=0,zl=null,Bl=!1,Vl=Ke(e,t),Hl=!1,Yl=Jl=ql=Kl=Gl=Wl=0,Zl=Xl=null,Ql=!1,t&8&&(t|=t&32);var r=e.entangledLanes;if(r!==0)for(e=e.entanglements,r&=t;0<r;){var i=31-Le(r),a=1<<i;t|=e[i],r&=~a}return Ul=t,$r(),n}function Cu(e,t){H=null,P.H=Rs,t===ba||t===Sa?(t=Oa(),X=3):t===xa?(t=Oa(),X=4):X=t===nc?8:typeof t==`object`&&t&&typeof t.then==`function`?6:1,zl=t,J===null&&(Wl=1,Xs(e,_i(t,e.current)))}function wu(){var e=to.current;return e===null?!0:(Y&4194048)===Y?no===null:(Y&62914560)===Y||Y&536870912?e===no:!1}function Tu(){var e=P.H;return P.H=Rs,e===null?Rs:e}function Eu(){var e=P.A;return P.A=Ll,e}function Du(){Wl=4,Bl||(Y&4194048)!==Y&&to.current!==null||(Vl=!0),!(Gl&134217727)&&!(Kl&134217727)||q===null||yu(q,Y,Jl,!1)}function Ou(e,t,n){var r=K;K|=2;var i=Tu(),a=Eu();(q!==e||Y!==t)&&(nu=null,Su(e,t)),t=!1;var o=Wl;a:do try{if(X!==0&&J!==null){var s=J,c=zl;switch(X){case 8:xu(),o=6;break a;case 3:case 2:case 9:case 6:to.current===null&&(t=!0);var l=X;if(X=0,zl=null,Pu(e,s,c,l),n&&Vl){o=0;break a}break;default:l=X,X=0,zl=null,Pu(e,s,c,l)}}ku(),o=Wl;break}catch(t){Cu(e,t)}while(1);return t&&e.shellSuspendCounter++,Gi=Wi=null,K=r,P.H=i,P.A=a,J===null&&(q=null,Y=0,$r()),o}function ku(){for(;J!==null;)Mu(J)}function Au(e,t){var n=K;K|=2;var r=Tu(),a=Eu();q!==e||Y!==t?(nu=null,tu=Te()+500,Su(e,t)):Vl=Ke(e,t);a:do try{if(X!==0&&J!==null){t=J;var o=zl;b:switch(X){case 1:X=0,zl=null,Pu(e,t,o,1);break;case 2:case 9:if(wa(o)){X=0,zl=null,Nu(t);break}t=function(){X!==2&&X!==9||q!==e||(X=7),rd(e)},o.then(t,t);break a;case 3:X=7;break a;case 4:X=5;break a;case 7:wa(o)?(X=0,zl=null,Nu(t)):(X=0,zl=null,Pu(e,t,o,7));break;case 5:var s=null;switch(J.tag){case 26:s=J.memoizedState;case 5:case 27:var c=J;if(s?Wf(s):c.stateNode.complete){X=0,zl=null;var l=c.sibling;if(l!==null)J=l;else{var u=c.return;u===null?J=null:(J=u,Fu(u))}break b}}X=0,zl=null,Pu(e,t,o,5);break;case 6:X=0,zl=null,Pu(e,t,o,6);break;case 8:xu(),Wl=6;break a;default:throw Error(i(462))}}ju();break}catch(t){Cu(e,t)}while(1);return Gi=Wi=null,P.H=r,P.A=a,K=n,J===null?(q=null,Y=0,$r(),Wl):0}function ju(){for(;J!==null&&!Ce();)Mu(J)}function Mu(e){var t=Mc(e.alternate,e,Ul);e.memoizedProps=e.pendingProps,t===null?Fu(e):J=t}function Nu(e){var t=e,n=t.alternate;switch(t.tag){case 15:case 0:t=gc(n,t,t.pendingProps,t.type,void 0,Y);break;case 11:t=gc(n,t,t.pendingProps,t.type.render,t.ref,Y);break;case 5:Oo(t);default:Bc(n,t),t=J=ui(t,Ul),t=Mc(n,t,Ul)}e.memoizedProps=e.pendingProps,t===null?Fu(e):J=t}function Pu(e,t,n,r){Gi=Wi=null,Oo(t),Aa=null,ja=0;var i=t.return;try{if(tc(e,i,t,n,Y)){Wl=1,Xs(e,_i(n,e.current)),J=null;return}}catch(t){if(i!==null)throw J=i,t;Wl=1,Xs(e,_i(n,e.current)),J=null;return}t.flags&32768?(V||r===1?e=!0:Vl||Y&536870912?e=!1:(Bl=e=!0,(r===2||r===9||r===3||r===6)&&(r=to.current,r!==null&&r.tag===13&&(r.flags|=16384))),Iu(t,e)):Fu(t)}function Fu(e){var t=e;do{if(t.flags&32768){Iu(t,Bl);return}e=t.return;var n=Rc(t.alternate,t,Ul);if(n!==null){J=n;return}if(t=t.sibling,t!==null){J=t;return}J=t=e}while(t!==null);Wl===0&&(Wl=5)}function Iu(e,t){do{var n=zc(e.alternate,e);if(n!==null){n.flags&=32767,J=n;return}if(n=e.return,n!==null&&(n.flags|=32768,n.subtreeFlags=0,n.deletions=null),!t&&(e=e.sibling,e!==null)){J=e;return}J=e=n}while(e!==null);Wl=6,J=null}function Lu(e,t,n,r,a,o,s,c,l){e.cancelPendingCommit=null;do Hu();while(iu!==0);if(K&6)throw Error(i(327));if(t!==null){if(t===e.current)throw Error(i(177));if(o=t.lanes|t.childLanes,o|=Qr,Ze(e,n,o,s,c,l),e===q&&(J=q=null,Y=0),ou=t,au=e,su=n,cu=o,lu=a,uu=r,t.subtreeFlags&10256||t.flags&10256?(e.callbackNode=null,e.callbackPriority=0,Xu(ke,function(){return Uu(),null})):(e.callbackNode=null,e.callbackPriority=0),r=(t.flags&13878)!=0,t.subtreeFlags&13878||r){r=P.T,P.T=null,a=F.p,F.p=2,s=K,K|=4;try{al(e,t,n)}finally{K=s,F.p=a,P.T=r}}iu=1,Ru(),zu(),Bu()}}function Ru(){if(iu===1){iu=0;var e=au,t=ou,n=(t.flags&13878)!=0;if(t.subtreeFlags&13878||n){n=P.T,P.T=null;var r=F.p;F.p=2;var i=K;K|=4;try{_l(t,e);var a=zd,o=Er(e.containerInfo),s=a.focusedElem,c=a.selectionRange;if(o!==s&&s&&s.ownerDocument&&Tr(s.ownerDocument.documentElement,s)){if(c!==null&&Dr(s)){var l=c.start,u=c.end;if(u===void 0&&(u=l),`selectionStart`in s)s.selectionStart=l,s.selectionEnd=Math.min(u,s.value.length);else{var d=s.ownerDocument||document,f=d&&d.defaultView||window;if(f.getSelection){var p=f.getSelection(),m=s.textContent.length,h=Math.min(c.start,m),g=c.end===void 0?h:Math.min(c.end,m);!p.extend&&h>g&&(o=g,g=h,h=o);var _=wr(s,h),v=wr(s,g);if(_&&v&&(p.rangeCount!==1||p.anchorNode!==_.node||p.anchorOffset!==_.offset||p.focusNode!==v.node||p.focusOffset!==v.offset)){var y=d.createRange();y.setStart(_.node,_.offset),p.removeAllRanges(),h>g?(p.addRange(y),p.extend(v.node,v.offset)):(y.setEnd(v.node,v.offset),p.addRange(y))}}}}for(d=[],p=s;p=p.parentNode;)p.nodeType===1&&d.push({element:p,left:p.scrollLeft,top:p.scrollTop});for(typeof s.focus==`function`&&s.focus(),s=0;s<d.length;s++){var b=d[s];b.element.scrollLeft=b.left,b.element.scrollTop=b.top}}sp=!!Rd,zd=Rd=null}finally{K=i,F.p=r,P.T=n}}e.current=t,iu=2}}function zu(){if(iu===2){iu=0;var e=au,t=ou,n=(t.flags&8772)!=0;if(t.subtreeFlags&8772||n){n=P.T,P.T=null;var r=F.p;F.p=2;var i=K;K|=4;try{ol(e,t.alternate,t)}finally{K=i,F.p=r,P.T=n}}iu=3}}function Bu(){if(iu===4||iu===3){iu=0,we();var e=au,t=ou,n=su,r=uu;t.subtreeFlags&10256||t.flags&10256?iu=5:(iu=0,ou=au=null,Vu(e,e.pendingLanes));var i=e.pendingLanes;if(i===0&&(ru=null),tt(n),t=t.stateNode,Fe&&typeof Fe.onCommitFiberRoot==`function`)try{Fe.onCommitFiberRoot(Pe,t,void 0,(t.current.flags&128)==128)}catch{}if(r!==null){t=P.T,i=F.p,F.p=2,P.T=null;try{for(var a=e.onRecoverableError,o=0;o<r.length;o++){var s=r[o];a(s.value,{componentStack:s.stack})}}finally{P.T=t,F.p=i}}su&3&&Hu(),rd(e),i=e.pendingLanes,n&261930&&i&42?e===fu?du++:(du=0,fu=e):du=0,id(0,!1)}}function Vu(e,t){(e.pooledCacheLanes&=t)===0&&(t=e.pooledCache,t!=null&&(e.pooledCache=null,sa(t)))}function Hu(){return Ru(),zu(),Bu(),Uu()}function Uu(){if(iu!==5)return!1;var e=au,t=cu;cu=0;var n=tt(su),r=P.T,a=F.p;try{F.p=32>n?32:n,P.T=null,n=lu,lu=null;var o=au,s=su;if(iu=0,ou=au=null,su=0,K&6)throw Error(i(331));var c=K;if(K|=4,Pl(o.current),El(o,o.current,s,n),K=c,id(0,!1),Fe&&typeof Fe.onPostCommitFiberRoot==`function`)try{Fe.onPostCommitFiberRoot(Pe,o)}catch{}return!0}finally{F.p=a,P.T=r,Vu(e,t)}}function Wu(e,t,n){t=_i(n,t),t=Qs(e.stateNode,t,2),e=Ha(e,t,2),e!==null&&(Xe(e,2),rd(e))}function Z(e,t,n){if(e.tag===3)Wu(e,e,n);else for(;t!==null;){if(t.tag===3){Wu(t,e,n);break}else if(t.tag===1){var r=t.stateNode;if(typeof t.type.getDerivedStateFromError==`function`||typeof r.componentDidCatch==`function`&&(ru===null||!ru.has(r))){e=_i(n,e),n=$s(2),r=Ha(t,n,2),r!==null&&(ec(n,r,t,e),Xe(r,2),rd(r));break}}t=t.return}}function Gu(e,t,n){var r=e.pingCache;if(r===null){r=e.pingCache=new Rl;var i=new Set;r.set(t,i)}else i=r.get(t),i===void 0&&(i=new Set,r.set(t,i));i.has(n)||(Hl=!0,i.add(n),e=Ku.bind(null,e,t,n),t.then(e,e))}function Ku(e,t,n){var r=e.pingCache;r!==null&&r.delete(t),e.pingedLanes|=e.suspendedLanes&n,e.warmLanes&=~n,q===e&&(Y&n)===n&&(Wl===4||Wl===3&&(Y&62914560)===Y&&300>Te()-$l?!(K&2)&&Su(e,0):ql|=n,Yl===Y&&(Yl=0)),rd(e)}function qu(e,t){t===0&&(t=Je()),e=ni(e,t),e!==null&&(Xe(e,t),rd(e))}function Ju(e){var t=e.memoizedState,n=0;t!==null&&(n=t.retryLane),qu(e,n)}function Yu(e,t){var n=0;switch(e.tag){case 31:case 13:var r=e.stateNode,a=e.memoizedState;a!==null&&(n=a.retryLane);break;case 19:r=e.stateNode;break;case 22:r=e.stateNode._retryCache;break;default:throw Error(i(314))}r!==null&&r.delete(t),qu(e,n)}function Xu(e,t){return xe(e,t)}var Zu=null,Qu=null,$u=!1,ed=!1,td=!1,nd=0;function rd(e){e!==Qu&&e.next===null&&(Qu===null?Zu=Qu=e:Qu=Qu.next=e),ed=!0,$u||($u=!0,ud())}function id(e,t){if(!td&&ed){td=!0;do for(var n=!1,r=Zu;r!==null;){if(!t)if(e!==0){var i=r.pendingLanes;if(i===0)var a=0;else{var o=r.suspendedLanes,s=r.pingedLanes;a=(1<<31-Le(42|e)+1)-1,a&=i&~(o&~s),a=a&201326741?a&201326741|1:a?a|2:0}a!==0&&(n=!0,ld(r,a))}else a=Y,a=Ge(r,r===q?a:0,r.cancelPendingCommit!==null||r.timeoutHandle!==-1),!(a&3)||Ke(r,a)||(n=!0,ld(r,a));r=r.next}while(n);td=!1}}function ad(){od()}function od(){ed=$u=!1;var e=0;nd!==0&&Gd()&&(e=nd);for(var t=Te(),n=null,r=Zu;r!==null;){var i=r.next,a=sd(r,t);a===0?(r.next=null,n===null?Zu=i:n.next=i,i===null&&(Qu=n)):(n=r,(e!==0||a&3)&&(ed=!0)),r=i}iu!==0&&iu!==5||id(e,!1),nd!==0&&(nd=0)}function sd(e,t){for(var n=e.suspendedLanes,r=e.pingedLanes,i=e.expirationTimes,a=e.pendingLanes&-62914561;0<a;){var o=31-Le(a),s=1<<o,c=i[o];c===-1?((s&n)===0||(s&r)!==0)&&(i[o]=qe(s,t)):c<=t&&(e.expiredLanes|=s),a&=~s}if(t=q,n=Y,n=Ge(e,e===t?n:0,e.cancelPendingCommit!==null||e.timeoutHandle!==-1),r=e.callbackNode,n===0||e===t&&(X===2||X===9)||e.cancelPendingCommit!==null)return r!==null&&r!==null&&Se(r),e.callbackNode=null,e.callbackPriority=0;if(!(n&3)||Ke(e,n)){if(t=n&-n,t===e.callbackPriority)return t;switch(r!==null&&Se(r),tt(n)){case 2:case 8:n=Oe;break;case 32:n=ke;break;case 268435456:n=je;break;default:n=ke}return r=cd.bind(null,e),n=xe(n,r),e.callbackPriority=t,e.callbackNode=n,t}return r!==null&&r!==null&&Se(r),e.callbackPriority=2,e.callbackNode=null,2}function cd(e,t){if(iu!==0&&iu!==5)return e.callbackNode=null,e.callbackPriority=0,null;var n=e.callbackNode;if(Hu()&&e.callbackNode!==n)return null;var r=Y;return r=Ge(e,e===q?r:0,e.cancelPendingCommit!==null||e.timeoutHandle!==-1),r===0?null:(gu(e,r,t),sd(e,Te()),e.callbackNode!=null&&e.callbackNode===n?cd.bind(null,e):null)}function ld(e,t){if(Hu())return null;gu(e,t,!0)}function ud(){Yd(function(){K&6?xe(De,ad):od()})}function dd(){if(nd===0){var e=ua;e===0&&(e=Ve,Ve<<=1,!(Ve&261888)&&(Ve=256)),nd=e}return nd}function fd(e){return e==null||typeof e==`symbol`||typeof e==`boolean`?null:typeof e==`function`?e:Zt(``+e)}function pd(e,t){var n=t.ownerDocument.createElement(`input`);return n.name=t.name,n.value=t.value,e.id&&n.setAttribute(`form`,e.id),t.parentNode.insertBefore(n,t),e=new FormData(e),n.parentNode.removeChild(n),e}function md(e,t,n,r,i){if(t===`submit`&&n&&n.stateNode===i){var a=fd((i[ot]||null).action),o=r.submitter;o&&(t=(t=o[ot]||null)?fd(t.formAction):o.getAttribute(`formAction`),t!==null&&(a=t,o=null));var s=new bn(`action`,`action`,null,r,i);e.push({event:s,listeners:[{instance:null,listener:function(){if(r.defaultPrevented){if(nd!==0){var e=o?pd(i,o):new FormData(i);ws(n,{pending:!0,data:e,method:i.method,action:a},null,e)}}else typeof a==`function`&&(s.preventDefault(),e=o?pd(i,o):new FormData(i),ws(n,{pending:!0,data:e,method:i.method,action:a},a,e))},currentTarget:i}]})}}for(var hd=0;hd<qr.length;hd++){var gd=qr[hd];Jr(gd.toLowerCase(),`on`+(gd[0].toUpperCase()+gd.slice(1)))}Jr(zr,`onAnimationEnd`),Jr(Br,`onAnimationIteration`),Jr(Vr,`onAnimationStart`),Jr(`dblclick`,`onDoubleClick`),Jr(`focusin`,`onFocus`),Jr(`focusout`,`onBlur`),Jr(Hr,`onTransitionRun`),Jr(Ur,`onTransitionStart`),Jr(Wr,`onTransitionCancel`),Jr(Gr,`onTransitionEnd`),St(`onMouseEnter`,[`mouseout`,`mouseover`]),St(`onMouseLeave`,[`mouseout`,`mouseover`]),St(`onPointerEnter`,[`pointerout`,`pointerover`]),St(`onPointerLeave`,[`pointerout`,`pointerover`]),xt(`onChange`,`change click focusin focusout input keydown keyup selectionchange`.split(` `)),xt(`onSelect`,`focusout contextmenu dragend focusin keydown keyup mousedown mouseup selectionchange`.split(` `)),xt(`onBeforeInput`,[`compositionend`,`keypress`,`textInput`,`paste`]),xt(`onCompositionEnd`,`compositionend focusout keydown keypress keyup mousedown`.split(` `)),xt(`onCompositionStart`,`compositionstart focusout keydown keypress keyup mousedown`.split(` `)),xt(`onCompositionUpdate`,`compositionupdate focusout keydown keypress keyup mousedown`.split(` `));var _d=`abort canplay canplaythrough durationchange emptied encrypted ended error loadeddata loadedmetadata loadstart pause play playing progress ratechange resize seeked seeking stalled suspend timeupdate volumechange waiting`.split(` `),vd=new Set(`beforetoggle cancel close invalid load scroll scrollend toggle`.split(` `).concat(_d));function yd(e,t){t=(t&4)!=0;for(var n=0;n<e.length;n++){var r=e[n],i=r.event;r=r.listeners;a:{var a=void 0;if(t)for(var o=r.length-1;0<=o;o--){var s=r[o],c=s.instance,l=s.currentTarget;if(s=s.listener,c!==a&&i.isPropagationStopped())break a;a=s,i.currentTarget=l;try{a(i)}catch(e){Yr(e)}i.currentTarget=null,a=c}else for(o=0;o<r.length;o++){if(s=r[o],c=s.instance,l=s.currentTarget,s=s.listener,c!==a&&i.isPropagationStopped())break a;a=s,i.currentTarget=l;try{a(i)}catch(e){Yr(e)}i.currentTarget=null,a=c}}}}function Q(e,t){var n=t[ct];n===void 0&&(n=t[ct]=new Set);var r=e+`__bubble`;n.has(r)||(Cd(t,e,2,!1),n.add(r))}function bd(e,t,n){var r=0;t&&(r|=4),Cd(n,e,r,t)}var xd=`_reactListening`+Math.random().toString(36).slice(2);function Sd(e){if(!e[xd]){e[xd]=!0,yt.forEach(function(t){t!==`selectionchange`&&(vd.has(t)||bd(t,!1,e),bd(t,!0,e))});var t=e.nodeType===9?e:e.ownerDocument;t===null||t[xd]||(t[xd]=!0,bd(`selectionchange`,!1,t))}}function Cd(e,t,n,r){switch(mp(t)){case 2:var i=cp;break;case 8:i=lp;break;default:i=up}n=i.bind(null,t,n,e),i=void 0,!ln||t!==`touchstart`&&t!==`touchmove`&&t!==`wheel`||(i=!0),r?i===void 0?e.addEventListener(t,n,!0):e.addEventListener(t,n,{capture:!0,passive:i}):i===void 0?e.addEventListener(t,n,!1):e.addEventListener(t,n,{passive:i})}function wd(e,t,n,r,i){var a=r;if(!(t&1)&&!(t&2)&&r!==null)a:for(;;){if(r===null)return;var s=r.tag;if(s===3||s===4){var c=r.stateNode.containerInfo;if(c===i)break;if(s===4)for(s=r.return;s!==null;){var l=s.tag;if((l===3||l===4)&&s.stateNode.containerInfo===i)return;s=s.return}for(;c!==null;){if(s=mt(c),s===null)return;if(l=s.tag,l===5||l===6||l===26||l===27){r=a=s;continue a}c=c.parentNode}}r=r.return}on(function(){var r=a,i=en(n),s=[];a:{var c=Kr.get(e);if(c!==void 0){var l=bn,u=e;switch(e){case`keypress`:if(hn(n)===0)break a;case`keydown`:case`keyup`:l=Rn;break;case`focusin`:u=`focus`,l=kn;break;case`focusout`:u=`blur`,l=kn;break;case`beforeblur`:case`afterblur`:l=kn;break;case`click`:if(n.button===2)break a;case`auxclick`:case`dblclick`:case`mousedown`:case`mousemove`:case`mouseup`:case`mouseout`:case`mouseover`:case`contextmenu`:l=Dn;break;case`drag`:case`dragend`:case`dragenter`:case`dragexit`:case`dragleave`:case`dragover`:case`dragstart`:case`drop`:l=On;break;case`touchcancel`:case`touchend`:case`touchmove`:case`touchstart`:l=Bn;break;case zr:case Br:case Vr:l=An;break;case Gr:l=Vn;break;case`scroll`:case`scrollend`:l=Sn;break;case`wheel`:l=Hn;break;case`copy`:case`cut`:case`paste`:l=jn;break;case`gotpointercapture`:case`lostpointercapture`:case`pointercancel`:case`pointerdown`:case`pointermove`:case`pointerout`:case`pointerover`:case`pointerup`:l=zn;break;case`toggle`:case`beforetoggle`:l=Un}var d=(t&4)!=0,f=!d&&(e===`scroll`||e===`scrollend`),p=d?c===null?null:c+`Capture`:c;d=[];for(var m=r,h;m!==null;){var g=m;if(h=g.stateNode,g=g.tag,g!==5&&g!==26&&g!==27||h===null||p===null||(g=sn(m,p),g!=null&&d.push(Td(m,g,h))),f)break;m=m.return}0<d.length&&(c=new l(c,u,null,n,i),s.push({event:c,listeners:d}))}}if(!(t&7)){a:{if(c=e===`mouseover`||e===`pointerover`,l=e===`mouseout`||e===`pointerout`,c&&n!==$t&&(u=n.relatedTarget||n.fromElement)&&(mt(u)||u[st]))break a;if((l||c)&&(c=i.window===i?i:(c=i.ownerDocument)?c.defaultView||c.parentWindow:window,l?(u=n.relatedTarget||n.toElement,l=r,u=u?mt(u):null,u!==null&&(f=o(u),d=u.tag,u!==f||d!==5&&d!==27&&d!==6)&&(u=null)):(l=null,u=r),l!==u)){if(d=Dn,g=`onMouseLeave`,p=`onMouseEnter`,m=`mouse`,(e===`pointerout`||e===`pointerover`)&&(d=zn,g=`onPointerLeave`,p=`onPointerEnter`,m=`pointer`),f=l==null?c:gt(l),h=u==null?c:gt(u),c=new d(g,m+`leave`,l,n,i),c.target=f,c.relatedTarget=h,g=null,mt(i)===r&&(d=new d(p,m+`enter`,u,n,i),d.target=h,d.relatedTarget=f,g=d),f=g,l&&u)b:{for(d=Dd,p=l,m=u,h=0,g=p;g;g=d(g))h++;g=0;for(var _=m;_;_=d(_))g++;for(;0<h-g;)p=d(p),h--;for(;0<g-h;)m=d(m),g--;for(;h--;){if(p===m||m!==null&&p===m.alternate){d=p;break b}p=d(p),m=d(m)}d=null}else d=null;l!==null&&Od(s,c,l,d,!1),u!==null&&f!==null&&Od(s,f,u,d,!0)}}a:{if(c=r?gt(r):window,l=c.nodeName&&c.nodeName.toLowerCase(),l===`select`||l===`input`&&c.type===`file`)var v=lr;else if(rr(c))if(ur)v=yr;else{v=_r;var y=gr}else l=c.nodeName,!l||l.toLowerCase()!==`input`||c.type!==`checkbox`&&c.type!==`radio`?r&&Jt(r.elementType)&&(v=lr):v=vr;if(v&&=v(e,r)){ir(s,v,n,i);break a}y&&y(e,c,r),e===`focusout`&&r&&c.type===`number`&&r.memoizedProps.value!=null&&Bt(c,`number`,c.value)}switch(y=r?gt(r):window,e){case`focusin`:(rr(y)||y.contentEditable===`true`)&&(kr=y,Ar=r,jr=null);break;case`focusout`:jr=Ar=kr=null;break;case`mousedown`:Mr=!0;break;case`contextmenu`:case`mouseup`:case`dragend`:Mr=!1,Nr(s,n,i);break;case`selectionchange`:if(Or)break;case`keydown`:case`keyup`:Nr(s,n,i)}var b;if(Gn)b:{switch(e){case`compositionstart`:var x=`onCompositionStart`;break b;case`compositionend`:x=`onCompositionEnd`;break b;case`compositionupdate`:x=`onCompositionUpdate`;break b}x=void 0}else $n?Zn(e,n)&&(x=`onCompositionEnd`):e===`keydown`&&n.keyCode===229&&(x=`onCompositionStart`);x&&(Jn&&n.locale!==`ko`&&($n||x!==`onCompositionStart`?x===`onCompositionEnd`&&$n&&(b=mn()):(dn=i,fn=`value`in dn?dn.value:dn.textContent,$n=!0)),y=Ed(r,x),0<y.length&&(x=new Mn(x,e,null,n,i),s.push({event:x,listeners:y}),b?x.data=b:(b=Qn(n),b!==null&&(x.data=b)))),(b=qn?er(e,n):tr(e,n))&&(x=Ed(r,`onBeforeInput`),0<x.length&&(y=new Mn(`onBeforeInput`,`beforeinput`,null,n,i),s.push({event:y,listeners:x}),y.data=b)),md(s,e,r,n,i)}yd(s,t)})}function Td(e,t,n){return{instance:e,listener:t,currentTarget:n}}function Ed(e,t){for(var n=t+`Capture`,r=[];e!==null;){var i=e,a=i.stateNode;if(i=i.tag,i!==5&&i!==26&&i!==27||a===null||(i=sn(e,n),i!=null&&r.unshift(Td(e,i,a)),i=sn(e,t),i!=null&&r.push(Td(e,i,a))),e.tag===3)return r;e=e.return}return[]}function Dd(e){if(e===null)return null;do e=e.return;while(e&&e.tag!==5&&e.tag!==27);return e||null}function Od(e,t,n,r,i){for(var a=t._reactName,o=[];n!==null&&n!==r;){var s=n,c=s.alternate,l=s.stateNode;if(s=s.tag,c!==null&&c===r)break;s!==5&&s!==26&&s!==27||l===null||(c=l,i?(l=sn(n,a),l!=null&&o.unshift(Td(n,l,c))):i||(l=sn(n,a),l!=null&&o.push(Td(n,l,c)))),n=n.return}o.length!==0&&e.push({event:t,listeners:o})}var kd=/\r\n?/g,Ad=/\u0000|\uFFFD/g;function jd(e){return(typeof e==`string`?e:``+e).replace(kd,`
`).replace(Ad,``)}function Md(e,t){return t=jd(t),jd(e)===t}function $(e,t,n,r,a,o){switch(n){case`children`:typeof r==`string`?t===`body`||t===`textarea`&&r===``||Wt(e,r):(typeof r==`number`||typeof r==`bigint`)&&t!==`body`&&Wt(e,``+r);break;case`className`:Ot(e,`class`,r);break;case`tabIndex`:Ot(e,`tabindex`,r);break;case`dir`:case`role`:case`viewBox`:case`width`:case`height`:Ot(e,n,r);break;case`style`:qt(e,r,o);break;case`data`:if(t!==`object`){Ot(e,`data`,r);break}case`src`:case`href`:if(r===``&&(t!==`a`||n!==`href`)){e.removeAttribute(n);break}if(r==null||typeof r==`function`||typeof r==`symbol`||typeof r==`boolean`){e.removeAttribute(n);break}r=Zt(``+r),e.setAttribute(n,r);break;case`action`:case`formAction`:if(typeof r==`function`){e.setAttribute(n,`javascript:throw new Error('A React form was unexpectedly submitted. If you called form.submit() manually, consider using form.requestSubmit() instead. If you\\'re trying to use event.stopPropagation() in a submit event handler, consider also calling event.preventDefault().')`);break}else typeof o==`function`&&(n===`formAction`?(t!==`input`&&$(e,t,`name`,a.name,a,null),$(e,t,`formEncType`,a.formEncType,a,null),$(e,t,`formMethod`,a.formMethod,a,null),$(e,t,`formTarget`,a.formTarget,a,null)):($(e,t,`encType`,a.encType,a,null),$(e,t,`method`,a.method,a,null),$(e,t,`target`,a.target,a,null)));if(r==null||typeof r==`symbol`||typeof r==`boolean`){e.removeAttribute(n);break}r=Zt(``+r),e.setAttribute(n,r);break;case`onClick`:r!=null&&(e.onclick=Qt);break;case`onScroll`:r!=null&&Q(`scroll`,e);break;case`onScrollEnd`:r!=null&&Q(`scrollend`,e);break;case`dangerouslySetInnerHTML`:if(r!=null){if(typeof r!=`object`||!(`__html`in r))throw Error(i(61));if(n=r.__html,n!=null){if(a.children!=null)throw Error(i(60));e.innerHTML=n}}break;case`multiple`:e.multiple=r&&typeof r!=`function`&&typeof r!=`symbol`;break;case`muted`:e.muted=r&&typeof r!=`function`&&typeof r!=`symbol`;break;case`suppressContentEditableWarning`:case`suppressHydrationWarning`:case`defaultValue`:case`defaultChecked`:case`innerHTML`:case`ref`:break;case`autoFocus`:break;case`xlinkHref`:if(r==null||typeof r==`function`||typeof r==`boolean`||typeof r==`symbol`){e.removeAttribute(`xlink:href`);break}n=Zt(``+r),e.setAttributeNS(`http://www.w3.org/1999/xlink`,`xlink:href`,n);break;case`contentEditable`:case`spellCheck`:case`draggable`:case`value`:case`autoReverse`:case`externalResourcesRequired`:case`focusable`:case`preserveAlpha`:r!=null&&typeof r!=`function`&&typeof r!=`symbol`?e.setAttribute(n,``+r):e.removeAttribute(n);break;case`inert`:case`allowFullScreen`:case`async`:case`autoPlay`:case`controls`:case`default`:case`defer`:case`disabled`:case`disablePictureInPicture`:case`disableRemotePlayback`:case`formNoValidate`:case`hidden`:case`loop`:case`noModule`:case`noValidate`:case`open`:case`playsInline`:case`readOnly`:case`required`:case`reversed`:case`scoped`:case`seamless`:case`itemScope`:r&&typeof r!=`function`&&typeof r!=`symbol`?e.setAttribute(n,``):e.removeAttribute(n);break;case`capture`:case`download`:!0===r?e.setAttribute(n,``):!1!==r&&r!=null&&typeof r!=`function`&&typeof r!=`symbol`?e.setAttribute(n,r):e.removeAttribute(n);break;case`cols`:case`rows`:case`size`:case`span`:r!=null&&typeof r!=`function`&&typeof r!=`symbol`&&!isNaN(r)&&1<=r?e.setAttribute(n,r):e.removeAttribute(n);break;case`rowSpan`:case`start`:r==null||typeof r==`function`||typeof r==`symbol`||isNaN(r)?e.removeAttribute(n):e.setAttribute(n,r);break;case`popover`:Q(`beforetoggle`,e),Q(`toggle`,e),Dt(e,`popover`,r);break;case`xlinkActuate`:kt(e,`http://www.w3.org/1999/xlink`,`xlink:actuate`,r);break;case`xlinkArcrole`:kt(e,`http://www.w3.org/1999/xlink`,`xlink:arcrole`,r);break;case`xlinkRole`:kt(e,`http://www.w3.org/1999/xlink`,`xlink:role`,r);break;case`xlinkShow`:kt(e,`http://www.w3.org/1999/xlink`,`xlink:show`,r);break;case`xlinkTitle`:kt(e,`http://www.w3.org/1999/xlink`,`xlink:title`,r);break;case`xlinkType`:kt(e,`http://www.w3.org/1999/xlink`,`xlink:type`,r);break;case`xmlBase`:kt(e,`http://www.w3.org/XML/1998/namespace`,`xml:base`,r);break;case`xmlLang`:kt(e,`http://www.w3.org/XML/1998/namespace`,`xml:lang`,r);break;case`xmlSpace`:kt(e,`http://www.w3.org/XML/1998/namespace`,`xml:space`,r);break;case`is`:Dt(e,`is`,r);break;case`innerText`:case`textContent`:break;default:(!(2<n.length)||n[0]!==`o`&&n[0]!==`O`||n[1]!==`n`&&n[1]!==`N`)&&(n=Yt.get(n)||n,Dt(e,n,r))}}function Nd(e,t,n,r,a,o){switch(n){case`style`:qt(e,r,o);break;case`dangerouslySetInnerHTML`:if(r!=null){if(typeof r!=`object`||!(`__html`in r))throw Error(i(61));if(n=r.__html,n!=null){if(a.children!=null)throw Error(i(60));e.innerHTML=n}}break;case`children`:typeof r==`string`?Wt(e,r):(typeof r==`number`||typeof r==`bigint`)&&Wt(e,``+r);break;case`onScroll`:r!=null&&Q(`scroll`,e);break;case`onScrollEnd`:r!=null&&Q(`scrollend`,e);break;case`onClick`:r!=null&&(e.onclick=Qt);break;case`suppressContentEditableWarning`:case`suppressHydrationWarning`:case`innerHTML`:case`ref`:break;case`innerText`:case`textContent`:break;default:if(!bt.hasOwnProperty(n))a:{if(n[0]===`o`&&n[1]===`n`&&(a=n.endsWith(`Capture`),t=n.slice(2,a?n.length-7:void 0),o=e[ot]||null,o=o==null?null:o[n],typeof o==`function`&&e.removeEventListener(t,o,a),typeof r==`function`)){typeof o!=`function`&&o!==null&&(n in e?e[n]=null:e.hasAttribute(n)&&e.removeAttribute(n)),e.addEventListener(t,r,a);break a}n in e?e[n]=r:!0===r?e.setAttribute(n,``):Dt(e,n,r)}}}function Pd(e,t,n){switch(t){case`div`:case`span`:case`svg`:case`path`:case`a`:case`g`:case`p`:case`li`:break;case`img`:Q(`error`,e),Q(`load`,e);var r=!1,a=!1,o;for(o in n)if(n.hasOwnProperty(o)){var s=n[o];if(s!=null)switch(o){case`src`:r=!0;break;case`srcSet`:a=!0;break;case`children`:case`dangerouslySetInnerHTML`:throw Error(i(137,t));default:$(e,t,o,s,n,null)}}a&&$(e,t,`srcSet`,n.srcSet,n,null),r&&$(e,t,`src`,n.src,n,null);return;case`input`:Q(`invalid`,e);var c=o=s=a=null,l=null,u=null;for(r in n)if(n.hasOwnProperty(r)){var d=n[r];if(d!=null)switch(r){case`name`:a=d;break;case`type`:s=d;break;case`checked`:l=d;break;case`defaultChecked`:u=d;break;case`value`:o=d;break;case`defaultValue`:c=d;break;case`children`:case`dangerouslySetInnerHTML`:if(d!=null)throw Error(i(137,t));break;default:$(e,t,r,d,n,null)}}zt(e,o,c,l,u,s,a,!1);return;case`select`:for(a in Q(`invalid`,e),r=s=o=null,n)if(n.hasOwnProperty(a)&&(c=n[a],c!=null))switch(a){case`value`:o=c;break;case`defaultValue`:s=c;break;case`multiple`:r=c;default:$(e,t,a,c,n,null)}t=o,n=s,e.multiple=!!r,t==null?n!=null&&Vt(e,!!r,n,!0):Vt(e,!!r,t,!1);return;case`textarea`:for(s in Q(`invalid`,e),o=a=r=null,n)if(n.hasOwnProperty(s)&&(c=n[s],c!=null))switch(s){case`value`:r=c;break;case`defaultValue`:a=c;break;case`children`:o=c;break;case`dangerouslySetInnerHTML`:if(c!=null)throw Error(i(91));break;default:$(e,t,s,c,n,null)}Ut(e,r,a,o);return;case`option`:for(l in n)if(n.hasOwnProperty(l)&&(r=n[l],r!=null))switch(l){case`selected`:e.selected=r&&typeof r!=`function`&&typeof r!=`symbol`;break;default:$(e,t,l,r,n,null)}return;case`dialog`:Q(`beforetoggle`,e),Q(`toggle`,e),Q(`cancel`,e),Q(`close`,e);break;case`iframe`:case`object`:Q(`load`,e);break;case`video`:case`audio`:for(r=0;r<_d.length;r++)Q(_d[r],e);break;case`image`:Q(`error`,e),Q(`load`,e);break;case`details`:Q(`toggle`,e);break;case`embed`:case`source`:case`link`:Q(`error`,e),Q(`load`,e);case`area`:case`base`:case`br`:case`col`:case`hr`:case`keygen`:case`meta`:case`param`:case`track`:case`wbr`:case`menuitem`:for(u in n)if(n.hasOwnProperty(u)&&(r=n[u],r!=null))switch(u){case`children`:case`dangerouslySetInnerHTML`:throw Error(i(137,t));default:$(e,t,u,r,n,null)}return;default:if(Jt(t)){for(d in n)n.hasOwnProperty(d)&&(r=n[d],r!==void 0&&Nd(e,t,d,r,n,void 0));return}}for(c in n)n.hasOwnProperty(c)&&(r=n[c],r!=null&&$(e,t,c,r,n,null))}function Fd(e,t,n,r){switch(t){case`div`:case`span`:case`svg`:case`path`:case`a`:case`g`:case`p`:case`li`:break;case`input`:var a=null,o=null,s=null,c=null,l=null,u=null,d=null;for(m in n){var f=n[m];if(n.hasOwnProperty(m)&&f!=null)switch(m){case`checked`:break;case`value`:break;case`defaultValue`:l=f;default:r.hasOwnProperty(m)||$(e,t,m,null,r,f)}}for(var p in r){var m=r[p];if(f=n[p],r.hasOwnProperty(p)&&(m!=null||f!=null))switch(p){case`type`:o=m;break;case`name`:a=m;break;case`checked`:u=m;break;case`defaultChecked`:d=m;break;case`value`:s=m;break;case`defaultValue`:c=m;break;case`children`:case`dangerouslySetInnerHTML`:if(m!=null)throw Error(i(137,t));break;default:m!==f&&$(e,t,p,m,r,f)}}Rt(e,s,c,l,u,d,o,a);return;case`select`:for(o in m=s=c=p=null,n)if(l=n[o],n.hasOwnProperty(o)&&l!=null)switch(o){case`value`:break;case`multiple`:m=l;default:r.hasOwnProperty(o)||$(e,t,o,null,r,l)}for(a in r)if(o=r[a],l=n[a],r.hasOwnProperty(a)&&(o!=null||l!=null))switch(a){case`value`:p=o;break;case`defaultValue`:c=o;break;case`multiple`:s=o;default:o!==l&&$(e,t,a,o,r,l)}t=c,n=s,r=m,p==null?!!r!=!!n&&(t==null?Vt(e,!!n,n?[]:``,!1):Vt(e,!!n,t,!0)):Vt(e,!!n,p,!1);return;case`textarea`:for(c in m=p=null,n)if(a=n[c],n.hasOwnProperty(c)&&a!=null&&!r.hasOwnProperty(c))switch(c){case`value`:break;case`children`:break;default:$(e,t,c,null,r,a)}for(s in r)if(a=r[s],o=n[s],r.hasOwnProperty(s)&&(a!=null||o!=null))switch(s){case`value`:p=a;break;case`defaultValue`:m=a;break;case`children`:break;case`dangerouslySetInnerHTML`:if(a!=null)throw Error(i(91));break;default:a!==o&&$(e,t,s,a,r,o)}Ht(e,p,m);return;case`option`:for(var h in n)if(p=n[h],n.hasOwnProperty(h)&&p!=null&&!r.hasOwnProperty(h))switch(h){case`selected`:e.selected=!1;break;default:$(e,t,h,null,r,p)}for(l in r)if(p=r[l],m=n[l],r.hasOwnProperty(l)&&p!==m&&(p!=null||m!=null))switch(l){case`selected`:e.selected=p&&typeof p!=`function`&&typeof p!=`symbol`;break;default:$(e,t,l,p,r,m)}return;case`img`:case`link`:case`area`:case`base`:case`br`:case`col`:case`embed`:case`hr`:case`keygen`:case`meta`:case`param`:case`source`:case`track`:case`wbr`:case`menuitem`:for(var g in n)p=n[g],n.hasOwnProperty(g)&&p!=null&&!r.hasOwnProperty(g)&&$(e,t,g,null,r,p);for(u in r)if(p=r[u],m=n[u],r.hasOwnProperty(u)&&p!==m&&(p!=null||m!=null))switch(u){case`children`:case`dangerouslySetInnerHTML`:if(p!=null)throw Error(i(137,t));break;default:$(e,t,u,p,r,m)}return;default:if(Jt(t)){for(var _ in n)p=n[_],n.hasOwnProperty(_)&&p!==void 0&&!r.hasOwnProperty(_)&&Nd(e,t,_,void 0,r,p);for(d in r)p=r[d],m=n[d],!r.hasOwnProperty(d)||p===m||p===void 0&&m===void 0||Nd(e,t,d,p,r,m);return}}for(var v in n)p=n[v],n.hasOwnProperty(v)&&p!=null&&!r.hasOwnProperty(v)&&$(e,t,v,null,r,p);for(f in r)p=r[f],m=n[f],!r.hasOwnProperty(f)||p===m||p==null&&m==null||$(e,t,f,p,r,m)}function Id(e){switch(e){case`css`:case`script`:case`font`:case`img`:case`image`:case`input`:case`link`:return!0;default:return!1}}function Ld(){if(typeof performance.getEntriesByType==`function`){for(var e=0,t=0,n=performance.getEntriesByType(`resource`),r=0;r<n.length;r++){var i=n[r],a=i.transferSize,o=i.initiatorType,s=i.duration;if(a&&s&&Id(o)){for(o=0,s=i.responseEnd,r+=1;r<n.length;r++){var c=n[r],l=c.startTime;if(l>s)break;var u=c.transferSize,d=c.initiatorType;u&&Id(d)&&(c=c.responseEnd,o+=u*(c<s?1:(s-l)/(c-l)))}if(--r,t+=8*(a+o)/(i.duration/1e3),e++,10<e)break}}if(0<e)return t/e/1e6}return navigator.connection&&(e=navigator.connection.downlink,typeof e==`number`)?e:5}var Rd=null,zd=null;function Bd(e){return e.nodeType===9?e:e.ownerDocument}function Vd(e){switch(e){case`http://www.w3.org/2000/svg`:return 1;case`http://www.w3.org/1998/Math/MathML`:return 2;default:return 0}}function Hd(e,t){if(e===0)switch(t){case`svg`:return 1;case`math`:return 2;default:return 0}return e===1&&t===`foreignObject`?0:e}function Ud(e,t){return e===`textarea`||e===`noscript`||typeof t.children==`string`||typeof t.children==`number`||typeof t.children==`bigint`||typeof t.dangerouslySetInnerHTML==`object`&&t.dangerouslySetInnerHTML!==null&&t.dangerouslySetInnerHTML.__html!=null}var Wd=null;function Gd(){var e=window.event;return e&&e.type===`popstate`?e===Wd?!1:(Wd=e,!0):(Wd=null,!1)}var Kd=typeof setTimeout==`function`?setTimeout:void 0,qd=typeof clearTimeout==`function`?clearTimeout:void 0,Jd=typeof Promise==`function`?Promise:void 0,Yd=typeof queueMicrotask==`function`?queueMicrotask:Jd===void 0?Kd:function(e){return Jd.resolve(null).then(e).catch(Xd)};function Xd(e){setTimeout(function(){throw e})}function Zd(e){return e===`head`}function Qd(e,t){var n=t,r=0;do{var i=n.nextSibling;if(e.removeChild(n),i&&i.nodeType===8)if(n=i.data,n===`/$`||n===`/&`){if(r===0){e.removeChild(i),Np(t);return}r--}else if(n===`$`||n===`$?`||n===`$~`||n===`$!`||n===`&`)r++;else if(n===`html`)pf(e.ownerDocument.documentElement);else if(n===`head`){n=e.ownerDocument.head,pf(n);for(var a=n.firstChild;a;){var o=a.nextSibling,s=a.nodeName;a[ft]||s===`SCRIPT`||s===`STYLE`||s===`LINK`&&a.rel.toLowerCase()===`stylesheet`||n.removeChild(a),a=o}}else n===`body`&&pf(e.ownerDocument.body);n=i}while(n);Np(t)}function $d(e,t){var n=e;e=0;do{var r=n.nextSibling;if(n.nodeType===1?t?(n._stashedDisplay=n.style.display,n.style.display=`none`):(n.style.display=n._stashedDisplay||``,n.getAttribute(`style`)===``&&n.removeAttribute(`style`)):n.nodeType===3&&(t?(n._stashedText=n.nodeValue,n.nodeValue=``):n.nodeValue=n._stashedText||``),r&&r.nodeType===8)if(n=r.data,n===`/$`){if(e===0)break;e--}else n!==`$`&&n!==`$?`&&n!==`$~`&&n!==`$!`||e++;n=r}while(n)}function ef(e){var t=e.firstChild;for(t&&t.nodeType===10&&(t=t.nextSibling);t;){var n=t;switch(t=t.nextSibling,n.nodeName){case`HTML`:case`HEAD`:case`BODY`:ef(n),pt(n);continue;case`SCRIPT`:case`STYLE`:continue;case`LINK`:if(n.rel.toLowerCase()===`stylesheet`)continue}e.removeChild(n)}}function tf(e,t,n,r){for(;e.nodeType===1;){var i=n;if(e.nodeName.toLowerCase()!==t.toLowerCase()){if(!r&&(e.nodeName!==`INPUT`||e.type!==`hidden`))break}else if(!r)if(t===`input`&&e.type===`hidden`){var a=i.name==null?null:``+i.name;if(i.type===`hidden`&&e.getAttribute(`name`)===a)return e}else return e;else if(!e[ft])switch(t){case`meta`:if(!e.hasAttribute(`itemprop`))break;return e;case`link`:if(a=e.getAttribute(`rel`),a===`stylesheet`&&e.hasAttribute(`data-precedence`)||a!==i.rel||e.getAttribute(`href`)!==(i.href==null||i.href===``?null:i.href)||e.getAttribute(`crossorigin`)!==(i.crossOrigin==null?null:i.crossOrigin)||e.getAttribute(`title`)!==(i.title==null?null:i.title))break;return e;case`style`:if(e.hasAttribute(`data-precedence`))break;return e;case`script`:if(a=e.getAttribute(`src`),(a!==(i.src==null?null:i.src)||e.getAttribute(`type`)!==(i.type==null?null:i.type)||e.getAttribute(`crossorigin`)!==(i.crossOrigin==null?null:i.crossOrigin))&&a&&e.hasAttribute(`async`)&&!e.hasAttribute(`itemprop`))break;return e;default:return e}if(e=cf(e.nextSibling),e===null)break}return null}function nf(e,t,n){if(t===``)return null;for(;e.nodeType!==3;)if((e.nodeType!==1||e.nodeName!==`INPUT`||e.type!==`hidden`)&&!n||(e=cf(e.nextSibling),e===null))return null;return e}function rf(e,t){for(;e.nodeType!==8;)if((e.nodeType!==1||e.nodeName!==`INPUT`||e.type!==`hidden`)&&!t||(e=cf(e.nextSibling),e===null))return null;return e}function af(e){return e.data===`$?`||e.data===`$~`}function of(e){return e.data===`$!`||e.data===`$?`&&e.ownerDocument.readyState!==`loading`}function sf(e,t){var n=e.ownerDocument;if(e.data===`$~`)e._reactRetry=t;else if(e.data!==`$?`||n.readyState!==`loading`)t();else{var r=function(){t(),n.removeEventListener(`DOMContentLoaded`,r)};n.addEventListener(`DOMContentLoaded`,r),e._reactRetry=r}}function cf(e){for(;e!=null;e=e.nextSibling){var t=e.nodeType;if(t===1||t===3)break;if(t===8){if(t=e.data,t===`$`||t===`$!`||t===`$?`||t===`$~`||t===`&`||t===`F!`||t===`F`)break;if(t===`/$`||t===`/&`)return null}}return e}var lf=null;function uf(e){e=e.nextSibling;for(var t=0;e;){if(e.nodeType===8){var n=e.data;if(n===`/$`||n===`/&`){if(t===0)return cf(e.nextSibling);t--}else n!==`$`&&n!==`$!`&&n!==`$?`&&n!==`$~`&&n!==`&`||t++}e=e.nextSibling}return null}function df(e){e=e.previousSibling;for(var t=0;e;){if(e.nodeType===8){var n=e.data;if(n===`$`||n===`$!`||n===`$?`||n===`$~`||n===`&`){if(t===0)return e;t--}else n!==`/$`&&n!==`/&`||t++}e=e.previousSibling}return null}function ff(e,t,n){switch(t=Bd(n),e){case`html`:if(e=t.documentElement,!e)throw Error(i(452));return e;case`head`:if(e=t.head,!e)throw Error(i(453));return e;case`body`:if(e=t.body,!e)throw Error(i(454));return e;default:throw Error(i(451))}}function pf(e){for(var t=e.attributes;t.length;)e.removeAttributeNode(t[0]);pt(e)}var mf=new Map,hf=new Set;function gf(e){return typeof e.getRootNode==`function`?e.getRootNode():e.nodeType===9?e:e.ownerDocument}var _f=F.d;F.d={f:vf,r:yf,D:Sf,C:Cf,L:wf,m:Tf,X:Df,S:Ef,M:Of};function vf(){var e=_f.f(),t=bu();return e||t}function yf(e){var t=ht(e);t!==null&&t.tag===5&&t.type===`form`?Es(t):_f.r(e)}var bf=typeof document>`u`?null:document;function xf(e,t,n){var r=bf;if(r&&typeof t==`string`&&t){var i=Lt(t);i=`link[rel="`+e+`"][href="`+i+`"]`,typeof n==`string`&&(i+=`[crossorigin="`+n+`"]`),hf.has(i)||(hf.add(i),e={rel:e,crossOrigin:n,href:t},r.querySelector(i)===null&&(t=r.createElement(`link`),Pd(t,`link`,e),vt(t),r.head.appendChild(t)))}}function Sf(e){_f.D(e),xf(`dns-prefetch`,e,null)}function Cf(e,t){_f.C(e,t),xf(`preconnect`,e,t)}function wf(e,t,n){_f.L(e,t,n);var r=bf;if(r&&e&&t){var i=`link[rel="preload"][as="`+Lt(t)+`"]`;t===`image`&&n&&n.imageSrcSet?(i+=`[imagesrcset="`+Lt(n.imageSrcSet)+`"]`,typeof n.imageSizes==`string`&&(i+=`[imagesizes="`+Lt(n.imageSizes)+`"]`)):i+=`[href="`+Lt(e)+`"]`;var a=i;switch(t){case`style`:a=Af(e);break;case`script`:a=Pf(e)}mf.has(a)||(e=h({rel:`preload`,href:t===`image`&&n&&n.imageSrcSet?void 0:e,as:t},n),mf.set(a,e),r.querySelector(i)!==null||t===`style`&&r.querySelector(jf(a))||t===`script`&&r.querySelector(Ff(a))||(t=r.createElement(`link`),Pd(t,`link`,e),vt(t),r.head.appendChild(t)))}}function Tf(e,t){_f.m(e,t);var n=bf;if(n&&e){var r=t&&typeof t.as==`string`?t.as:`script`,i=`link[rel="modulepreload"][as="`+Lt(r)+`"][href="`+Lt(e)+`"]`,a=i;switch(r){case`audioworklet`:case`paintworklet`:case`serviceworker`:case`sharedworker`:case`worker`:case`script`:a=Pf(e)}if(!mf.has(a)&&(e=h({rel:`modulepreload`,href:e},t),mf.set(a,e),n.querySelector(i)===null)){switch(r){case`audioworklet`:case`paintworklet`:case`serviceworker`:case`sharedworker`:case`worker`:case`script`:if(n.querySelector(Ff(a)))return}r=n.createElement(`link`),Pd(r,`link`,e),vt(r),n.head.appendChild(r)}}}function Ef(e,t,n){_f.S(e,t,n);var r=bf;if(r&&e){var i=_t(r).hoistableStyles,a=Af(e);t||=`default`;var o=i.get(a);if(!o){var s={loading:0,preload:null};if(o=r.querySelector(jf(a)))s.loading=5;else{e=h({rel:`stylesheet`,href:e,"data-precedence":t},n),(n=mf.get(a))&&Rf(e,n);var c=o=r.createElement(`link`);vt(c),Pd(c,`link`,e),c._p=new Promise(function(e,t){c.onload=e,c.onerror=t}),c.addEventListener(`load`,function(){s.loading|=1}),c.addEventListener(`error`,function(){s.loading|=2}),s.loading|=4,Lf(o,t,r)}o={type:`stylesheet`,instance:o,count:1,state:s},i.set(a,o)}}}function Df(e,t){_f.X(e,t);var n=bf;if(n&&e){var r=_t(n).hoistableScripts,i=Pf(e),a=r.get(i);a||(a=n.querySelector(Ff(i)),a||(e=h({src:e,async:!0},t),(t=mf.get(i))&&zf(e,t),a=n.createElement(`script`),vt(a),Pd(a,`link`,e),n.head.appendChild(a)),a={type:`script`,instance:a,count:1,state:null},r.set(i,a))}}function Of(e,t){_f.M(e,t);var n=bf;if(n&&e){var r=_t(n).hoistableScripts,i=Pf(e),a=r.get(i);a||(a=n.querySelector(Ff(i)),a||(e=h({src:e,async:!0,type:`module`},t),(t=mf.get(i))&&zf(e,t),a=n.createElement(`script`),vt(a),Pd(a,`link`,e),n.head.appendChild(a)),a={type:`script`,instance:a,count:1,state:null},r.set(i,a))}}function kf(e,t,n,r){var a=(a=ce.current)?gf(a):null;if(!a)throw Error(i(446));switch(e){case`meta`:case`title`:return null;case`style`:return typeof n.precedence==`string`&&typeof n.href==`string`?(t=Af(n.href),n=_t(a).hoistableStyles,r=n.get(t),r||(r={type:`style`,instance:null,count:0,state:null},n.set(t,r)),r):{type:`void`,instance:null,count:0,state:null};case`link`:if(n.rel===`stylesheet`&&typeof n.href==`string`&&typeof n.precedence==`string`){e=Af(n.href);var o=_t(a).hoistableStyles,s=o.get(e);if(s||(a=a.ownerDocument||a,s={type:`stylesheet`,instance:null,count:0,state:{loading:0,preload:null}},o.set(e,s),(o=a.querySelector(jf(e)))&&!o._p&&(s.instance=o,s.state.loading=5),mf.has(e)||(n={rel:`preload`,as:`style`,href:n.href,crossOrigin:n.crossOrigin,integrity:n.integrity,media:n.media,hrefLang:n.hrefLang,referrerPolicy:n.referrerPolicy},mf.set(e,n),o||Nf(a,e,n,s.state))),t&&r===null)throw Error(i(528,``));return s}if(t&&r!==null)throw Error(i(529,``));return null;case`script`:return t=n.async,n=n.src,typeof n==`string`&&t&&typeof t!=`function`&&typeof t!=`symbol`?(t=Pf(n),n=_t(a).hoistableScripts,r=n.get(t),r||(r={type:`script`,instance:null,count:0,state:null},n.set(t,r)),r):{type:`void`,instance:null,count:0,state:null};default:throw Error(i(444,e))}}function Af(e){return`href="`+Lt(e)+`"`}function jf(e){return`link[rel="stylesheet"][`+e+`]`}function Mf(e){return h({},e,{"data-precedence":e.precedence,precedence:null})}function Nf(e,t,n,r){e.querySelector(`link[rel="preload"][as="style"][`+t+`]`)?r.loading=1:(t=e.createElement(`link`),r.preload=t,t.addEventListener(`load`,function(){return r.loading|=1}),t.addEventListener(`error`,function(){return r.loading|=2}),Pd(t,`link`,n),vt(t),e.head.appendChild(t))}function Pf(e){return`[src="`+Lt(e)+`"]`}function Ff(e){return`script[async]`+e}function If(e,t,n){if(t.count++,t.instance===null)switch(t.type){case`style`:var r=e.querySelector(`style[data-href~="`+Lt(n.href)+`"]`);if(r)return t.instance=r,vt(r),r;var a=h({},n,{"data-href":n.href,"data-precedence":n.precedence,href:null,precedence:null});return r=(e.ownerDocument||e).createElement(`style`),vt(r),Pd(r,`style`,a),Lf(r,n.precedence,e),t.instance=r;case`stylesheet`:a=Af(n.href);var o=e.querySelector(jf(a));if(o)return t.state.loading|=4,t.instance=o,vt(o),o;r=Mf(n),(a=mf.get(a))&&Rf(r,a),o=(e.ownerDocument||e).createElement(`link`),vt(o);var s=o;return s._p=new Promise(function(e,t){s.onload=e,s.onerror=t}),Pd(o,`link`,r),t.state.loading|=4,Lf(o,n.precedence,e),t.instance=o;case`script`:return o=Pf(n.src),(a=e.querySelector(Ff(o)))?(t.instance=a,vt(a),a):(r=n,(a=mf.get(o))&&(r=h({},n),zf(r,a)),e=e.ownerDocument||e,a=e.createElement(`script`),vt(a),Pd(a,`link`,r),e.head.appendChild(a),t.instance=a);case`void`:return null;default:throw Error(i(443,t.type))}else t.type===`stylesheet`&&!(t.state.loading&4)&&(r=t.instance,t.state.loading|=4,Lf(r,n.precedence,e));return t.instance}function Lf(e,t,n){for(var r=n.querySelectorAll(`link[rel="stylesheet"][data-precedence],style[data-precedence]`),i=r.length?r[r.length-1]:null,a=i,o=0;o<r.length;o++){var s=r[o];if(s.dataset.precedence===t)a=s;else if(a!==i)break}a?a.parentNode.insertBefore(e,a.nextSibling):(t=n.nodeType===9?n.head:n,t.insertBefore(e,t.firstChild))}function Rf(e,t){e.crossOrigin??=t.crossOrigin,e.referrerPolicy??=t.referrerPolicy,e.title??=t.title}function zf(e,t){e.crossOrigin??=t.crossOrigin,e.referrerPolicy??=t.referrerPolicy,e.integrity??=t.integrity}var Bf=null;function Vf(e,t,n){if(Bf===null){var r=new Map,i=Bf=new Map;i.set(n,r)}else i=Bf,r=i.get(n),r||(r=new Map,i.set(n,r));if(r.has(e))return r;for(r.set(e,null),n=n.getElementsByTagName(e),i=0;i<n.length;i++){var a=n[i];if(!(a[ft]||a[at]||e===`link`&&a.getAttribute(`rel`)===`stylesheet`)&&a.namespaceURI!==`http://www.w3.org/2000/svg`){var o=a.getAttribute(t)||``;o=e+o;var s=r.get(o);s?s.push(a):r.set(o,[a])}}return r}function Hf(e,t,n){e=e.ownerDocument||e,e.head.insertBefore(n,t===`title`?e.querySelector(`head > title`):null)}function Uf(e,t,n){if(n===1||t.itemProp!=null)return!1;switch(e){case`meta`:case`title`:return!0;case`style`:if(typeof t.precedence!=`string`||typeof t.href!=`string`||t.href===``)break;return!0;case`link`:if(typeof t.rel!=`string`||typeof t.href!=`string`||t.href===``||t.onLoad||t.onError)break;switch(t.rel){case`stylesheet`:return e=t.disabled,typeof t.precedence==`string`&&e==null;default:return!0}case`script`:if(t.async&&typeof t.async!=`function`&&typeof t.async!=`symbol`&&!t.onLoad&&!t.onError&&t.src&&typeof t.src==`string`)return!0}return!1}function Wf(e){return!(e.type===`stylesheet`&&!(e.state.loading&3))}function Gf(e,t,n,r){if(n.type===`stylesheet`&&(typeof r.media!=`string`||!1!==matchMedia(r.media).matches)&&!(n.state.loading&4)){if(n.instance===null){var i=Af(r.href),a=t.querySelector(jf(i));if(a){t=a._p,typeof t==`object`&&t&&typeof t.then==`function`&&(e.count++,e=Jf.bind(e),t.then(e,e)),n.state.loading|=4,n.instance=a,vt(a);return}a=t.ownerDocument||t,r=Mf(r),(i=mf.get(i))&&Rf(r,i),a=a.createElement(`link`),vt(a);var o=a;o._p=new Promise(function(e,t){o.onload=e,o.onerror=t}),Pd(a,`link`,r),n.instance=a}e.stylesheets===null&&(e.stylesheets=new Map),e.stylesheets.set(n,t),(t=n.state.preload)&&!(n.state.loading&3)&&(e.count++,n=Jf.bind(e),t.addEventListener(`load`,n),t.addEventListener(`error`,n))}}var Kf=0;function qf(e,t){return e.stylesheets&&e.count===0&&Xf(e,e.stylesheets),0<e.count||0<e.imgCount?function(n){var r=setTimeout(function(){if(e.stylesheets&&Xf(e,e.stylesheets),e.unsuspend){var t=e.unsuspend;e.unsuspend=null,t()}},6e4+t);0<e.imgBytes&&Kf===0&&(Kf=62500*Ld());var i=setTimeout(function(){if(e.waitingForImages=!1,e.count===0&&(e.stylesheets&&Xf(e,e.stylesheets),e.unsuspend)){var t=e.unsuspend;e.unsuspend=null,t()}},(e.imgBytes>Kf?50:800)+t);return e.unsuspend=n,function(){e.unsuspend=null,clearTimeout(r),clearTimeout(i)}}:null}function Jf(){if(this.count--,this.count===0&&(this.imgCount===0||!this.waitingForImages)){if(this.stylesheets)Xf(this,this.stylesheets);else if(this.unsuspend){var e=this.unsuspend;this.unsuspend=null,e()}}}var Yf=null;function Xf(e,t){e.stylesheets=null,e.unsuspend!==null&&(e.count++,Yf=new Map,t.forEach(Zf,e),Yf=null,Jf.call(e))}function Zf(e,t){if(!(t.state.loading&4)){var n=Yf.get(e);if(n)var r=n.get(null);else{n=new Map,Yf.set(e,n);for(var i=e.querySelectorAll(`link[data-precedence],style[data-precedence]`),a=0;a<i.length;a++){var o=i[a];(o.nodeName===`LINK`||o.getAttribute(`media`)!==`not all`)&&(n.set(o.dataset.precedence,o),r=o)}r&&n.set(null,r)}i=t.instance,o=i.getAttribute(`data-precedence`),a=n.get(o)||r,a===r&&n.set(null,i),n.set(o,i),this.count++,r=Jf.bind(this),i.addEventListener(`load`,r),i.addEventListener(`error`,r),a?a.parentNode.insertBefore(i,a.nextSibling):(e=e.nodeType===9?e.head:e,e.insertBefore(i,e.firstChild)),t.state.loading|=4}}var Qf={$$typeof:C,Provider:null,Consumer:null,_currentValue:ne,_currentValue2:ne,_threadCount:0};function $f(e,t,n,r,i,a,o,s,c){this.tag=1,this.containerInfo=e,this.pingCache=this.current=this.pendingChildren=null,this.timeoutHandle=-1,this.callbackNode=this.next=this.pendingContext=this.context=this.cancelPendingCommit=null,this.callbackPriority=0,this.expirationTimes=Ye(-1),this.entangledLanes=this.shellSuspendCounter=this.errorRecoveryDisabledLanes=this.expiredLanes=this.warmLanes=this.pingedLanes=this.suspendedLanes=this.pendingLanes=0,this.entanglements=Ye(0),this.hiddenUpdates=Ye(null),this.identifierPrefix=r,this.onUncaughtError=i,this.onCaughtError=a,this.onRecoverableError=o,this.pooledCache=null,this.pooledCacheLanes=0,this.formState=c,this.incompleteTransitions=new Map}function ep(e,t,n,r,i,a,o,s,c,l,u,d){return e=new $f(e,t,n,o,c,l,u,d,s),t=1,!0===a&&(t|=24),a=si(3,null,null,t),e.current=a,a.stateNode=e,t=oa(),t.refCount++,e.pooledCache=t,t.refCount++,a.memoizedState={element:r,isDehydrated:n,cache:t},za(a),e}function tp(e){return e?(e=ai,e):ai}function np(e,t,n,r,i,a){i=tp(i),r.context===null?r.context=i:r.pendingContext=i,r=Va(t),r.payload={element:n},a=a===void 0?null:a,a!==null&&(r.callback=a),n=Ha(e,r,t),n!==null&&(hu(n,e,t),Ua(n,e,t))}function rp(e,t){if(e=e.memoizedState,e!==null&&e.dehydrated!==null){var n=e.retryLane;e.retryLane=n!==0&&n<t?n:t}}function ip(e,t){rp(e,t),(e=e.alternate)&&rp(e,t)}function ap(e){if(e.tag===13||e.tag===31){var t=ni(e,67108864);t!==null&&hu(t,e,67108864),ip(e,67108864)}}function op(e){if(e.tag===13||e.tag===31){var t=pu();t=z(t);var n=ni(e,t);n!==null&&hu(n,e,t),ip(e,t)}}var sp=!0;function cp(e,t,n,r){var i=P.T;P.T=null;var a=F.p;try{F.p=2,up(e,t,n,r)}finally{F.p=a,P.T=i}}function lp(e,t,n,r){var i=P.T;P.T=null;var a=F.p;try{F.p=8,up(e,t,n,r)}finally{F.p=a,P.T=i}}function up(e,t,n,r){if(sp){var i=dp(r);if(i===null)wd(e,t,r,fp,n),Cp(e,r);else if(Tp(i,e,t,n,r))r.stopPropagation();else if(Cp(e,r),t&4&&-1<Sp.indexOf(e)){for(;i!==null;){var a=ht(i);if(a!==null)switch(a.tag){case 3:if(a=a.stateNode,a.current.memoizedState.isDehydrated){var o=We(a.pendingLanes);if(o!==0){var s=a;for(s.pendingLanes|=2,s.entangledLanes|=2;o;){var c=1<<31-Le(o);s.entanglements[1]|=c,o&=~c}rd(a),!(K&6)&&(tu=Te()+500,id(0,!1))}}break;case 31:case 13:s=ni(a,2),s!==null&&hu(s,a,2),bu(),ip(a,2)}if(a=dp(r),a===null&&wd(e,t,r,fp,n),a===i)break;i=a}i!==null&&r.stopPropagation()}else wd(e,t,r,null,n)}}function dp(e){return e=en(e),pp(e)}var fp=null;function pp(e){if(fp=null,e=mt(e),e!==null){var t=o(e);if(t===null)e=null;else{var n=t.tag;if(n===13){if(e=s(t),e!==null)return e;e=null}else if(n===31){if(e=c(t),e!==null)return e;e=null}else if(n===3){if(t.stateNode.current.memoizedState.isDehydrated)return t.tag===3?t.stateNode.containerInfo:null;e=null}else t!==e&&(e=null)}}return fp=e,null}function mp(e){switch(e){case`beforetoggle`:case`cancel`:case`click`:case`close`:case`contextmenu`:case`copy`:case`cut`:case`auxclick`:case`dblclick`:case`dragend`:case`dragstart`:case`drop`:case`focusin`:case`focusout`:case`input`:case`invalid`:case`keydown`:case`keypress`:case`keyup`:case`mousedown`:case`mouseup`:case`paste`:case`pause`:case`play`:case`pointercancel`:case`pointerdown`:case`pointerup`:case`ratechange`:case`reset`:case`resize`:case`seeked`:case`submit`:case`toggle`:case`touchcancel`:case`touchend`:case`touchstart`:case`volumechange`:case`change`:case`selectionchange`:case`textInput`:case`compositionstart`:case`compositionend`:case`compositionupdate`:case`beforeblur`:case`afterblur`:case`beforeinput`:case`blur`:case`fullscreenchange`:case`focus`:case`hashchange`:case`popstate`:case`select`:case`selectstart`:return 2;case`drag`:case`dragenter`:case`dragexit`:case`dragleave`:case`dragover`:case`mousemove`:case`mouseout`:case`mouseover`:case`pointermove`:case`pointerout`:case`pointerover`:case`scroll`:case`touchmove`:case`wheel`:case`mouseenter`:case`mouseleave`:case`pointerenter`:case`pointerleave`:return 8;case`message`:switch(Ee()){case De:return 2;case Oe:return 8;case ke:case Ae:return 32;case je:return 268435456;default:return 32}default:return 32}}var hp=!1,gp=null,_p=null,vp=null,yp=new Map,bp=new Map,xp=[],Sp=`mousedown mouseup touchcancel touchend touchstart auxclick dblclick pointercancel pointerdown pointerup dragend dragstart drop compositionend compositionstart keydown keypress keyup input textInput copy cut paste click change contextmenu reset`.split(` `);function Cp(e,t){switch(e){case`focusin`:case`focusout`:gp=null;break;case`dragenter`:case`dragleave`:_p=null;break;case`mouseover`:case`mouseout`:vp=null;break;case`pointerover`:case`pointerout`:yp.delete(t.pointerId);break;case`gotpointercapture`:case`lostpointercapture`:bp.delete(t.pointerId)}}function wp(e,t,n,r,i,a){return e===null||e.nativeEvent!==a?(e={blockedOn:t,domEventName:n,eventSystemFlags:r,nativeEvent:a,targetContainers:[i]},t!==null&&(t=ht(t),t!==null&&ap(t)),e):(e.eventSystemFlags|=r,t=e.targetContainers,i!==null&&t.indexOf(i)===-1&&t.push(i),e)}function Tp(e,t,n,r,i){switch(t){case`focusin`:return gp=wp(gp,e,t,n,r,i),!0;case`dragenter`:return _p=wp(_p,e,t,n,r,i),!0;case`mouseover`:return vp=wp(vp,e,t,n,r,i),!0;case`pointerover`:var a=i.pointerId;return yp.set(a,wp(yp.get(a)||null,e,t,n,r,i)),!0;case`gotpointercapture`:return a=i.pointerId,bp.set(a,wp(bp.get(a)||null,e,t,n,r,i)),!0}return!1}function Ep(e){var t=mt(e.target);if(t!==null){var n=o(t);if(n!==null){if(t=n.tag,t===13){if(t=s(n),t!==null){e.blockedOn=t,rt(e.priority,function(){op(n)});return}}else if(t===31){if(t=c(n),t!==null){e.blockedOn=t,rt(e.priority,function(){op(n)});return}}else if(t===3&&n.stateNode.current.memoizedState.isDehydrated){e.blockedOn=n.tag===3?n.stateNode.containerInfo:null;return}}}e.blockedOn=null}function Dp(e){if(e.blockedOn!==null)return!1;for(var t=e.targetContainers;0<t.length;){var n=dp(e.nativeEvent);if(n===null){n=e.nativeEvent;var r=new n.constructor(n.type,n);$t=r,n.target.dispatchEvent(r),$t=null}else return t=ht(n),t!==null&&ap(t),e.blockedOn=n,!1;t.shift()}return!0}function Op(e,t,n){Dp(e)&&n.delete(t)}function kp(){hp=!1,gp!==null&&Dp(gp)&&(gp=null),_p!==null&&Dp(_p)&&(_p=null),vp!==null&&Dp(vp)&&(vp=null),yp.forEach(Op),bp.forEach(Op)}function Ap(e,n){e.blockedOn===n&&(e.blockedOn=null,hp||(hp=!0,t.unstable_scheduleCallback(t.unstable_NormalPriority,kp)))}var jp=null;function Mp(e){jp!==e&&(jp=e,t.unstable_scheduleCallback(t.unstable_NormalPriority,function(){jp===e&&(jp=null);for(var t=0;t<e.length;t+=3){var n=e[t],r=e[t+1],i=e[t+2];if(typeof r!=`function`){if(pp(r||n)===null)continue;break}var a=ht(n);a!==null&&(e.splice(t,3),t-=3,ws(a,{pending:!0,data:i,method:n.method,action:r},r,i))}}))}function Np(e){function t(t){return Ap(t,e)}gp!==null&&Ap(gp,e),_p!==null&&Ap(_p,e),vp!==null&&Ap(vp,e),yp.forEach(t),bp.forEach(t);for(var n=0;n<xp.length;n++){var r=xp[n];r.blockedOn===e&&(r.blockedOn=null)}for(;0<xp.length&&(n=xp[0],n.blockedOn===null);)Ep(n),n.blockedOn===null&&xp.shift();if(n=(e.ownerDocument||e).$$reactFormReplay,n!=null)for(r=0;r<n.length;r+=3){var i=n[r],a=n[r+1],o=i[ot]||null;if(typeof a==`function`)o||Mp(n);else if(o){var s=null;if(a&&a.hasAttribute(`formAction`)){if(i=a,o=a[ot]||null)s=o.formAction;else if(pp(i)!==null)continue}else s=o.action;typeof s==`function`?n[r+1]=s:(n.splice(r,3),r-=3),Mp(n)}}}function Pp(){function e(e){e.canIntercept&&e.info===`react-transition`&&e.intercept({handler:function(){return new Promise(function(e){return i=e})},focusReset:`manual`,scroll:`manual`})}function t(){i!==null&&(i(),i=null),r||setTimeout(n,20)}function n(){if(!r&&!navigation.transition){var e=navigation.currentEntry;e&&e.url!=null&&navigation.navigate(e.url,{state:e.getState(),info:`react-transition`,history:`replace`})}}if(typeof navigation==`object`){var r=!1,i=null;return navigation.addEventListener(`navigate`,e),navigation.addEventListener(`navigatesuccess`,t),navigation.addEventListener(`navigateerror`,t),setTimeout(n,100),function(){r=!0,navigation.removeEventListener(`navigate`,e),navigation.removeEventListener(`navigatesuccess`,t),navigation.removeEventListener(`navigateerror`,t),i!==null&&(i(),i=null)}}}function Fp(e){this._internalRoot=e}Ip.prototype.render=Fp.prototype.render=function(e){var t=this._internalRoot;if(t===null)throw Error(i(409));var n=t.current;np(n,pu(),e,t,null,null)},Ip.prototype.unmount=Fp.prototype.unmount=function(){var e=this._internalRoot;if(e!==null){this._internalRoot=null;var t=e.containerInfo;np(e.current,2,null,e,null,null),bu(),t[st]=null}};function Ip(e){this._internalRoot=e}Ip.prototype.unstable_scheduleHydration=function(e){if(e){var t=nt();e={blockedOn:null,target:e,priority:t};for(var n=0;n<xp.length&&t!==0&&t<xp[n].priority;n++);xp.splice(n,0,e),n===0&&Ep(e)}};var Lp=n.version;if(Lp!==`19.2.7`)throw Error(i(527,Lp,`19.2.7`));F.findDOMNode=function(e){var t=e._reactInternals;if(t===void 0)throw typeof e.render==`function`?Error(i(188)):(e=Object.keys(e).join(`,`),Error(i(268,e)));return e=d(t),e=e===null?null:p(e),e=e===null?null:e.stateNode,e};var Rp={bundleType:0,version:`19.2.7`,rendererPackageName:`react-dom`,currentDispatcherRef:P,reconcilerVersion:`19.2.7`};if(typeof __REACT_DEVTOOLS_GLOBAL_HOOK__<`u`){var zp=__REACT_DEVTOOLS_GLOBAL_HOOK__;if(!zp.isDisabled&&zp.supportsFiber)try{Pe=zp.inject(Rp),Fe=zp}catch{}}e.createRoot=function(e,t){if(!a(e))throw Error(i(299));var n=!1,r=``,o=qs,s=Js,c=Ys;return t!=null&&(!0===t.unstable_strictMode&&(n=!0),t.identifierPrefix!==void 0&&(r=t.identifierPrefix),t.onUncaughtError!==void 0&&(o=t.onUncaughtError),t.onCaughtError!==void 0&&(s=t.onCaughtError),t.onRecoverableError!==void 0&&(c=t.onRecoverableError)),t=ep(e,1,!1,null,null,n,r,null,o,s,c,Pp),e[st]=t.current,Sd(e),new Fp(t)}})),g=o(((e,t)=>{function n(){if(!(typeof __REACT_DEVTOOLS_GLOBAL_HOOK__>`u`||typeof __REACT_DEVTOOLS_GLOBAL_HOOK__.checkDCE!=`function`))try{__REACT_DEVTOOLS_GLOBAL_HOOK__.checkDCE(n)}catch(e){console.error(e)}}n(),t.exports=h()})),_=c(u(),1),v=c(g(),1),y=(()=>{let e=new Int32Array(46);e[0]=0,e[1]=1;for(let t=2;t<46;t++)e[t]=e[t-1]+e[t-2]|0;return e})(),b=class{constructor(e=1){this.state=e|0||1}nextU32(){this.state=this.state+2654435769|0;let e=this.state;return e=Math.imul(e^e>>>16,2246822507),e=Math.imul(e^e>>>13,3266489909),(e^e>>>16)>>>0}nextMod(e){return this.nextU32()%(e>>>0)}},x=`// Numerak/engine/wgsl_libs/mwn_golden_arith.wgsl
// Canonical Register-Resident Golden Numerics WGSL Library.
//
// Implements the exact scalar/register algorithms matching Numerak's GPU processes:
//   - MWNGoldenMultiplyProcess:  2-Term Lucas Butterfly F_r * L_k = F_{r+k} + (-1)^k F_{r-k}
//   - MWNGoldenDivideProcess:    Shifted-Divisor T[m] = D * F_m + Reversible Zeckendorf Division/Mod
//   - MWNPisanoModProcess:       Zero-Multiplication Pisano Reflection F_n mod F_m
//   - MWNSquareIdentitySProcess: Pure-Bitshift Identity S Squaring x^2 = sum 2^(2i) + sum 2^(i+j+1)
//   - Golden Power Identities:   gExp(n) = F_{n+2}, F_{2k} = F_k * L_k, F_{2k+1} = F_k^2 + F_{k+1}^2
//
// Zero floating-point ops, zero hardware '/', zero hardware '%', and zero hardware '*' inside
// these Golden arithmetic primitives.

var<private> GOLDEN_FIB_U32: array<u32, 48> = array<u32, 48>(
  0u, 1u, 1u, 2u, 3u, 5u, 8u, 13u, 21u, 34u, 55u, 89u, 144u, 233u, 377u, 610u,
  987u, 1597u, 2584u, 4181u, 6765u, 10946u, 17711u, 28657u, 46368u, 75025u,
  121393u, 196418u, 317811u, 514229u, 832040u, 1346269u, 2178309u, 3524578u,
  5702887u, 9227465u, 14930352u, 24157817u, 39088169u, 63245986u, 102334155u,
  165580141u, 267914296u, 433494437u, 701408733u, 1134903170u, 1836311903u, 2971215073u
);

var<private> GOLDEN_LUCAS_U32: array<u32, 46> = array<u32, 46>(
  2u, 1u, 3u, 4u, 7u, 11u, 18u, 29u, 47u, 76u, 123u, 199u, 322u, 521u, 843u, 1364u,
  2207u, 3571u, 5778u, 9349u, 15127u, 24476u, 39603u, 64079u, 103682u, 167761u,
  271443u, 439204u, 710647u, 1149851u, 1860498u, 3010349u, 4870847u, 7881196u,
  12752043u, 20633239u, 33385282u, 54018521u, 87403803u, 141422324u, 228826127u,
  370248451u, 599074578u, 969323029u, 1568397607u, 2537720636u
);

// MSB-jump estimator: ceil(log_phi(2) * (bits + 1)) via (x * 1475) >> 10 with shift-add only.
fn mwn_golden_msb_jump(v: u32) -> u32 {
  let bp1 = firstLeadingBit(v) + 1u;
  return ((bp1 << 10u) + (bp1 << 8u) + (bp1 << 7u) + (bp1 << 6u) + (bp1 << 1u) + bp1) >> 10u;
}

// -----------------------------------------------------------------------------
// 1. GOLDEN SHIFT MULTIPLY (MWNGoldenMultiplyProcess: 2-Term Lucas Butterfly)
//    Exact Identity: F_r * L_k = F_{r+k} + (-1)^k F_{r-k}
// -----------------------------------------------------------------------------

fn mwn_golden_mul_butterfly_u32(r: u32, k: u32) -> u32 {
  if (r == 0u) { return 0u; }
  if (k == 0u) { return GOLDEN_FIB_U32[r] << 1u; }
  if (k == 1u) { return GOLDEN_FIB_U32[r]; }
  if (r <= 2u) { return GOLDEN_LUCAS_U32[k]; }
  let sum_rk = GOLDEN_FIB_U32[r + k];
  if (r > k) {
    let diff = GOLDEN_FIB_U32[r - k];
    return select(sum_rk - diff, sum_rk + diff, (k & 1u) == 0u);
  }
  if (r == k) {
    return sum_rk;
  }
  let diff = GOLDEN_FIB_U32[k - r];
  return select(sum_rk - diff, sum_rk + diff, (r & 1u) != 0u);
}

// Multiply a single Fibonacci ordinal F_r by arbitrary unsigned b via Lucas decomposition.
fn mwn_golden_mul_fib_u32(r: u32, b_in: u32) -> u32 {
  if (r == 0u || b_in == 0u) { return 0u; }
  if (r <= 2u) { return b_in; }
  var rem = b_in;
  var acc: u32 = 0u;
  if (rem >= 3u) {
    var k = min(mwn_golden_msb_jump(rem) + 1u, 45u);
    loop {
      if (rem < 3u || k < 2u) { break; }
      let lk = GOLDEN_LUCAS_U32[k];
      if (lk <= rem) {
        rem -= lk;
        acc += mwn_golden_mul_butterfly_u32(r, k);
      }
      k -= 1u;
    }
  }
  if (rem == 2u) {
    acc += GOLDEN_FIB_U32[r] << 1u;
  } else if (rem == 1u) {
    acc += GOLDEN_FIB_U32[r];
  }
  return acc;
}

fn mwn_golden_mul_fib_i32(r: u32, b_in: i32) -> i32 {
  if (r == 0u || b_in == 0) { return 0; }
  let neg = b_in < 0;
  let abs_b = select(u32(b_in), 0u - u32(b_in), neg);
  let prod = mwn_golden_mul_fib_u32(r, abs_b);
  return select(i32(prod), -i32(prod), neg);
}

// General u32 Golden Shift Multiplication via Zeckendorf(a) x Lucas(b) 2-Term Butterfly.
fn mwn_golden_mul_lucas_u32(a_in: u32, b_in: u32) -> u32 {
  if (a_in == 0u || b_in == 0u) { return 0u; }
  if (a_in == 1u) { return b_in; }
  if (b_in == 1u) { return a_in; }
  if (a_in == 2u) { return b_in << 1u; }
  if (b_in == 2u) { return a_in << 1u; }

  // Decompose b_in into Lucas ordinals once
  var l_ords: array<u32, 24>;
  var l_cnt: u32 = 0u;
  var rem_b = b_in;
  if (rem_b >= 3u) {
    var k = min(mwn_golden_msb_jump(rem_b) + 1u, 45u);
    loop {
      if (rem_b < 3u || k < 2u) { break; }
      let lk = GOLDEN_LUCAS_U32[k];
      if (lk <= rem_b) {
        rem_b -= lk;
        l_ords[l_cnt] = k;
        l_cnt += 1u;
      }
      k -= 1u;
    }
  }
  if (rem_b == 2u) {
    l_ords[l_cnt] = 0u; // L_0 = 2
    l_cnt += 1u;
  } else if (rem_b == 1u) {
    l_ords[l_cnt] = 1u; // L_1 = 1
    l_cnt += 1u;
  }

  // Stream Fibonacci ordinals of a_in and apply 2-Term Lucas Butterfly against l_ords
  var acc: u32 = 0u;
  var rem_a = a_in;
  var r = min(mwn_golden_msb_jump(rem_a) + 3u, 47u);
  loop {
    if (rem_a == 0u || r < 2u) { break; }
    let fr = GOLDEN_FIB_U32[r];
    if (fr <= rem_a) {
      rem_a -= fr;
      for (var j: u32 = 0u; j < l_cnt; j += 1u) {
        acc += mwn_golden_mul_butterfly_u32(r, l_ords[j]);
      }
      if (r >= 2u) { r -= 1u; } // Zeckendorf non-adjacency skip
    }
    if (r == 0u) { break; }
    r -= 1u;
  }
  return acc;
}

fn mwn_golden_mul_lucas_i32(a_in: i32, b_in: i32) -> i32 {
  if (a_in == 0 || b_in == 0) { return 0; }
  let neg = (a_in < 0) != (b_in < 0);
  let abs_a = select(u32(a_in), 0u - u32(a_in), a_in < 0);
  let abs_b = select(u32(b_in), 0u - u32(b_in), b_in < 0);
  let prod = mwn_golden_mul_lucas_u32(abs_a, abs_b);
  return select(i32(prod), -i32(prod), neg);
}

// Multiply a Dirty Dorf vec4<u32> Fibonacci-ordinal cell directly by signed integer b_in
// without converting the cell back to binary first.
fn mwn_golden_mul_dirty_cell_i32(c: vec4<u32>, max_slots: u32, b_in: i32) -> i32 {
  let sc = (c.x >> 20u) & 3u;
  if (sc == 0u || b_in == 0) { return 0; }
  let neg = (sc == 2u) != (b_in < 0);
  let abs_b = select(u32(b_in), 0u - u32(b_in), b_in < 0);
  let slots = clamp(max_slots, 2u, 16u);

  var l_ords: array<u32, 24>;
  var l_cnt: u32 = 0u;
  var rem_b = abs_b;
  if (rem_b >= 3u) {
    var k = min(mwn_golden_msb_jump(rem_b) + 1u, 45u);
    loop {
      if (rem_b < 3u || k < 2u) { break; }
      let lk = GOLDEN_LUCAS_U32[k];
      if (lk <= rem_b) {
        rem_b -= lk;
        l_ords[l_cnt] = k;
        l_cnt += 1u;
      }
      k -= 1u;
    }
  }
  if (rem_b == 2u) { l_ords[l_cnt] = 0u; l_cnt += 1u; }
  else if (rem_b == 1u) { l_ords[l_cnt] = 1u; l_cnt += 1u; }

  var acc: u32 = 0u;
  for (var s: u32 = 0u; s < slots; s += 1u) {
    let w = select(select(select(c.x, c.y, s >= 4u), c.z, s >= 8u), c.w, s >= 12u);
    let r = (w >> ((s & 3u) * 5u)) & 31u;
    if (r >= 2u) {
      for (var j: u32 = 0u; j < l_cnt; j += 1u) {
        acc += mwn_golden_mul_butterfly_u32(r, l_ords[j]);
      }
    }
  }
  return select(i32(acc), -i32(acc), neg);
}

// -----------------------------------------------------------------------------
// 2. GOLDEN SHIFT DIVISION & MODULO (MWNGoldenDivideProcess)
//    Shifted-Divisor ladder T[m] = D * F_m + Reversible Zeckendorf Shift-Subtract.
//    Returns vec2<u32>(quotient, remainder) with 0 '/', 0 '%', 0 '*'.
// -----------------------------------------------------------------------------

fn mwn_golden_divrem_u32(num: u32, den: u32) -> vec2<u32> {
  if (den == 0u || num < den) { return vec2<u32>(0u, num); }
  if (den == 1u) { return vec2<u32>(num, 0u); }
  if ((den & (den - 1u)) == 0u) {
    let sh = countTrailingZeros(den);
    return vec2<u32>(num >> sh, num & (den - 1u));
  }

  var rem = num;
  var t_a = den;     // D * F_1
  var t_b = den;     // D * F_2
  var f_a: u32 = 1u; // F_1
  var f_b: u32 = 1u; // F_2

  loop {
    if (t_b > rem - t_a) { break; }
    let t_c = t_a + t_b;
    t_a = t_b;
    t_b = t_c;
    let f_c = f_a + f_b;
    f_a = f_b;
    f_b = f_c;
  }

  var q: u32 = 0u;
  loop {
    if (rem >= t_b) {
      rem -= t_b;
      q += f_b;
    }
    if (f_b == 1u) { break; }
    let t_prev = t_b - t_a;
    t_b = t_a;
    t_a = t_prev;
    let f_prev = f_b - f_a;
    f_b = f_a;
    f_a = f_prev;
  }
  return vec2<u32>(q, rem);
}

fn mwn_golden_div_u32(num: u32, den: u32) -> u32 {
  return mwn_golden_divrem_u32(num, den).x;
}

fn mwn_golden_mod_u32(num: u32, den: u32) -> u32 {
  return mwn_golden_divrem_u32(num, den).y;
}

// Signed truncated-toward-zero Golden division + exact remainder:
// returns vec2<i32>(q, r) such that num == q * den + r.
fn mwn_golden_divrem_i32(num: i32, den: i32) -> vec2<i32> {
  if (den == 0) { return vec2<i32>(0, num); }
  let neg_n = num < 0;
  let neg_d = den < 0;
  let abs_n = select(u32(num), 0u - u32(num), neg_n);
  let abs_d = select(u32(den), 0u - u32(den), neg_d);
  let qr = mwn_golden_divrem_u32(abs_n, abs_d);
  let q_i = select(i32(qr.x), -i32(qr.x), neg_n != neg_d);
  let r_i = select(i32(qr.y), -i32(qr.y), neg_n);
  return vec2<i32>(q_i, r_i);
}

fn mwn_golden_div_i32(num: i32, den: i32) -> i32 {
  return mwn_golden_divrem_i32(num, den).x;
}

// -----------------------------------------------------------------------------
// 3. GOLDEN PISANO MODULO (MWNPisanoModProcess / mwn_adic.wgsl)
//    Zero-multiplication closed-form F_n mod F_m via Pisano reflection.
// -----------------------------------------------------------------------------

fn mwn_golden_pisano_reflect_z(z: u32, m_base: u32) -> vec2<u32> {
  let qr = mwn_golden_divrem_u32(z, m_base);
  let rank = qr.x;
  let i = qr.y;
  if (i == 0u) { return vec2<u32>(0u, 1u); }

  let is_odd = (m_base & 1u) == 1u;
  if (is_odd) {
    if (rank == 0u) { return vec2<u32>(i, 1u); }
    if (rank == 2u) { return vec2<u32>(i, 0u); }
    let j = m_base - i;
    let i_odd = (i & 1u) == 1u;
    if (rank == 1u) { return vec2<u32>(j, select(0u, 1u, i_odd)); }
    return vec2<u32>(j, select(1u, 0u, i_odd));
  }
  if (rank == 0u) { return vec2<u32>(i, 1u); }
  let j = m_base - i;
  let j_odd = (j & 1u) == 1u;
  return vec2<u32>(j, select(0u, 1u, j_odd));
}

fn mwn_golden_pisano_mod_fib_u32(n: u32, m_ord: u32) -> u32 {
  if (m_ord <= 2u) { return 0u; }
  let is_odd = (m_ord & 1u) == 1u;
  let period = select(m_ord << 1u, m_ord << 2u, is_odd);
  let z = mwn_golden_mod_u32(n, period);
  let refl = mwn_golden_pisano_reflect_z(z, m_ord);
  if (refl.x == 0u) { return 0u; }
  let fr = GOLDEN_FIB_U32[refl.x];
  if (refl.y == 1u) { return fr; }
  return GOLDEN_FIB_U32[m_ord] - fr;
}

// -----------------------------------------------------------------------------
// 4. IDENTITY S SQUARING & GOLDEN POWER IDENTITIES (MWNSquareIdentitySProcess, gExp)
//    x^2 = sum_{b_i=1} 2^(2i) + sum_{i<j} 2^(i+j+1)
// -----------------------------------------------------------------------------

fn mwn_identity_s_square_u32(x: u32) -> u32 {
  var rem = x;
  var acc: u32 = 0u;
  loop {
    if (rem == 0u) { break; }
    let i = countTrailingZeros(rem);
    rem &= rem - 1u;
    acc += (1u << (i << 1u)) + (rem << (i + 1u));
  }
  return acc;
}

fn mwn_identity_s_square_u64(x: u32) -> vec2<u32> {
  var rem = x;
  var lo: u32 = 0u;
  var hi: u32 = 0u;
  loop {
    if (rem == 0u) { break; }
    let i = countTrailingZeros(rem);
    rem &= rem - 1u;
    let two_i = i << 1u;
    if (two_i < 32u) {
      let b_lo = 1u << two_i;
      let n_lo = lo + b_lo;
      hi += select(0u, 1u, n_lo < lo);
      lo = n_lo;
    } else {
      hi += 1u << (two_i - 32u);
    }
    if (rem != 0u) {
      let sh = i + 1u;
      let c_lo = rem << sh;
      let c_hi = rem >> (32u - sh);
      let n_lo = lo + c_lo;
      hi += c_hi + select(0u, 1u, n_lo < lo);
      lo = n_lo;
    }
  }
  return vec2<u32>(lo, hi);
}

// Integer exponentiation base^exp via Identity S squaring + Lucas Butterfly multiplication.
fn mwn_golden_pow_u32(base_in: u32, exp_in: u32) -> u32 {
  var res: u32 = 1u;
  var b = base_in;
  var e = exp_in;
  loop {
    if (e == 0u) { break; }
    if ((e & 1u) != 0u) {
      res = mwn_golden_mul_lucas_u32(res, b);
    }
    e >>= 1u;
    if (e != 0u) {
      b = mwn_identity_s_square_u32(b);
    }
  }
  return res;
}

// Exact Golden Exponential Identity: gExp(n) = round(phi^(n+2) / sqrt(5)) = F_{n+2}.
fn mwn_golden_gexp_u32(n: u32) -> u32 {
  return GOLDEN_FIB_U32[min(n + 2u, 47u)];
}

// Exact Fibonacci Doubling Power Identity:
//   F_{2k}   = F_k * L_k  (via 2-Term Lucas Butterfly)
//   F_{2k+1} = F_k^2 + F_{k+1}^2 (via Identity S Squaring)
fn mwn_golden_fib_double_u32(k: u32) -> vec2<u32> {
  let fk = GOLDEN_FIB_U32[min(k, 23u)];
  let fkp1 = GOLDEN_FIB_U32[min(k + 1u, 24u)];
  let f2k = mwn_golden_mul_butterfly_u32(min(k, 23u), min(k, 23u));
  let f2kp1 = mwn_identity_s_square_u32(fk) + mwn_identity_s_square_u32(fkp1);
  return vec2<u32>(f2k, f2kp1);
}

// Overflow-safe exact Golden ratio scaling: trunc(x * F_{num_ord} / F_{den_ord})
// Uses 2-Term Lucas Butterfly multiply + Zeckendorf shifted-divisor divide.
fn mwn_golden_scale_fib_ratio_i32(x: i32, num_ord: u32, den_ord: u32) -> i32 {
  if (x == 0 || num_ord == 0u) { return 0; }
  let neg = x < 0;
  let abs_x = select(u32(x), 0u - u32(x), neg);
  let den = GOLDEN_FIB_U32[min(den_ord, 47u)];
  if (den == 0u) { return 0; }
  var out_u: u32 = 0u;
  if (abs_x < 1048576u && num_ord <= 20u) {
    out_u = mwn_golden_div_u32(mwn_golden_mul_fib_u32(num_ord, abs_x), den);
  } else {
    let qr = mwn_golden_divrem_u32(abs_x, den);
    let hi_part = mwn_golden_mul_fib_u32(num_ord, qr.x);
    let lo_part = mwn_golden_div_u32(mwn_golden_mul_fib_u32(num_ord, qr.y), den);
    out_u = hi_part + lo_part;
  }
  return select(i32(out_u), -i32(out_u), neg);
}
`,S={hiddenDim:64,numHops:4,weightTied:!1,numNodeFeatures:16,dirtySlots:8,maxWeightOrd:10,batchSize:64,polMargin:233,valWeight:2,gradDivHeadOrd:15,gradDivMpOrd:16,gradDivInOrd:15,stepCapHead:3,stepCapMp:3,stepCapIn:3,seed:1597},C=36,w=256,T=`
${x}

var<private> FIB_TBL: array<i32, 35> = array<i32, 35>(
  0, 1, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233, 377, 610, 987, 1597,
  2584, 4181, 6765, 10946, 17711, 28657, 46368, 75025, 121393, 196418,
  317811, 514229, 832040, 1346269, 2178309, 3524578, 5702887
);

fn fib_at(k: i32) -> i32 {
  return FIB_TBL[u32(clamp(k, 0, 34))];
}

fn fib_ord_floor(abs_v: i32) -> i32 {
  if (abs_v <= 0) { return 0; }
  var lo: i32 = 2;
  var hi: i32 = 30;
  loop {
    if (lo >= hi) { break; }
    let mid = (lo + hi + 1) >> 1u;
    if (FIB_TBL[u32(mid)] <= abs_v) { lo = mid; } else { hi = mid - 1; }
  }
  return lo;
}

fn get_slot(c: vec4<u32>, j: u32) -> u32 {
  let w = select(select(select(c.x, c.y, j >= 4u), c.z, j >= 8u), c.w, j >= 12u);
  return (w >> ((j & 3u) * 5u)) & 31u;
}

fn set_slot(c: ptr<function, vec4<u32>>, j: u32, val: u32) {
  let sh = (j & 3u) * 5u;
  let mask = ~(31u << sh);
  let v = (val & 31u) << sh;
  let wi = j >> 2u;
  if (wi == 0u) { (*c).x = ((*c).x & mask) | v; }
  else if (wi == 1u) { (*c).y = ((*c).y & mask) | v; }
  else if (wi == 2u) { (*c).z = ((*c).z & mask) | v; }
  else { (*c).w = ((*c).w & mask) | v; }
}

fn finalize_dirty_cell(c_in: vec4<u32>, sign_val: i32, slots: u32) -> vec4<u32> {
  if (sign_val == 0) { return vec4<u32>(0u); }
  var any_nz = false;
  for (var j: u32 = 0u; j < slots; j++) {
    if (get_slot(c_in, j) >= 2u) { any_nz = true; break; }
  }
  if (!any_nz) { return vec4<u32>(0u); }
  var c = c_in;
  let sc: u32 = select(2u, 1u, sign_val > 0);
  c.x = (c.x & 0x000FFFFFu) | (sc << 20u);
  return c;
}

fn eval_dirty_cell(c: vec4<u32>, max_slots: u32) -> i32 {
  let sc = (c.x >> 20u) & 3u;
  if (sc == 0u) { return 0; }
  let slots = clamp(max_slots, 2u, 16u);
  var mag: i32 = 0;
  for (var j: u32 = 0u; j < slots; j++) {
    let o = get_slot(c, j);
    if (o >= 2u) { mag += FIB_TBL[o]; }
  }
  return select(mag, -mag, sc == 2u);
}

fn pack_dirty_magnitude(sign_val: i32, mag_in: i32, max_ord: i32, max_slots: u32) -> vec4<u32> {
  let m_ord = clamp(max_ord, 6, 28);
  var rem = min(mag_in, FIB_TBL[u32(m_ord)]);
  if (rem <= 0 || sign_val == 0) { return vec4<u32>(0u); }
  var c = vec4<u32>(0u);
  let slots = clamp(max_slots, 2u, 16u);
  var slot: u32 = 0u;
  for (var k: i32 = m_ord; k >= 2; k--) {
    if (slot >= slots) { break; }
    let fv = FIB_TBL[u32(k)];
    if (fv <= rem) {
      set_slot(&c, slot, u32(k));
      rem -= fv;
      slot++;
    }
  }
  return finalize_dirty_cell(c, sign_val, slots);
}

fn reshape_dirty_cell(cell_in: vec4<u32>, dir: i32, step_ord_in: i32, max_ord: i32, max_slots: u32) -> vec4<u32> {
  let slots = clamp(max_slots, 2u, 16u);
  let m_ord = clamp(max_ord, 6, 28);
  let step_ord = clamp(step_ord_in, 2, max(2, m_ord - 2));
  let sc = (cell_in.x >> 20u) & 3u;
  let s: i32 = select(select(0, -1, sc == 2u), 1, sc == 1u);

  if (s == 0) {
    var fresh = vec4<u32>(0u);
    set_slot(&fresh, 0u, u32(step_ord));
    return finalize_dirty_cell(fresh, dir, slots);
  }

  var c = cell_in;
  if (s == dir) {
    let ideal_leaf = u32(step_ord + 1);
    for (var j: u32 = 0u; j < slots; j++) {
      let oj = get_slot(c, j);
      if (oj == ideal_leaf && i32(oj) + 1 <= m_ord) {
        set_slot(&c, j, oj + 1u);
        return finalize_dirty_cell(c, s, slots);
      }
    }
    var empty_idx: i32 = -1;
    for (var j: u32 = 0u; j < slots; j++) {
      if (get_slot(c, j) == 0u) { empty_idx = i32(j); break; }
    }
    if (empty_idx >= 0) {
      for (var j: u32 = 0u; j < slots; j++) {
        let r = i32(get_slot(c, j));
        if (r >= step_ord + 2 && r >= 4) {
          set_slot(&c, j, u32(r - 1));
          set_slot(&c, u32(empty_idx), u32(r - 2));
          if (u32(r - 2) == ideal_leaf && (r - 1) <= m_ord) {
            set_slot(&c, u32(empty_idx), u32(r - 1));
            return finalize_dirty_cell(c, s, slots);
          }
          break;
        }
      }
      for (var j: u32 = 0u; j < slots; j++) {
        if (get_slot(c, j) == 0u) {
          set_slot(&c, j, u32(step_ord));
          return finalize_dirty_cell(c, s, slots);
        }
      }
    }
    for (var i: u32 = 0u; i < slots; i++) {
      let ri = get_slot(c, i);
      if (ri < 2u || i32(ri) + 2 > m_ord) { continue; }
      for (var j: u32 = i + 1u; j < slots; j++) {
        let rj = get_slot(c, j);
        if (rj == ri + 1u) {
          set_slot(&c, i, ri + 2u);
          set_slot(&c, j, u32(step_ord));
          return finalize_dirty_cell(c, s, slots);
        }
      }
    }
    let cur_mag = abs(eval_dirty_cell(cell_in, slots));
    return pack_dirty_magnitude(s, cur_mag + FIB_TBL[u32(step_ord)], m_ord, slots);
  } else {
    let ideal_leaf = u32(step_ord + 2);
    for (var j: u32 = 0u; j < slots; j++) {
      let oj = get_slot(c, j);
      if (oj == ideal_leaf && oj >= 3u) {
        set_slot(&c, j, oj - 1u);
        return finalize_dirty_cell(c, s, slots);
      }
      if (oj == u32(step_ord)) {
        set_slot(&c, j, 0u);
        return finalize_dirty_cell(c, s, slots);
      }
    }
    let cur_mag = abs(eval_dirty_cell(cell_in, slots));
    let step_v = FIB_TBL[u32(step_ord)];
    if (cur_mag > step_v) {
      return pack_dirty_magnitude(s, cur_mag - step_v, m_ord, slots);
    } else if (cur_mag == step_v) {
      return vec4<u32>(0u);
    } else {
      return pack_dirty_magnitude(-s, step_v - cur_mag, m_ord, slots);
    }
  }
}

struct GnnParams {
  N: u32,
  F_in: u32,
  D: u32,
  num_hops: u32,
  weight_tied: u32,
  batch_size: u32,
  batch_offset: u32,
  ds_count: u32,
  epoch: u32,
  eval_mode: u32,
  cur_hop: u32,
  pol_margin: i32,
  val_weight: i32,
  dirty_slots: u32,
  max_weight_ord: i32,
  div_head: i32,
  div_mp: i32,
  div_in: i32,
  cap_head: i32,
  cap_mp: i32,
  cap_in: i32,
  // Weight offsets (in cells)
  off_w_in: u32,
  off_b_in: u32,
  off_w_mp: u32,
  mp_stride: u32,
  off_w_pol: u32,
  off_b_pol: u32,
  off_w_pass: u32,
  off_b_pass: u32,
  off_w_val_avg: u32,
  off_w_val_max: u32,
  off_b_val: u32,
  // Activation buffer offsets (in i32 words)
  off_h: u32,       // [(HOPS+1) * B * N * D]
  off_dpre: u32,    // [HOPS * B * N * D]
  off_pool: u32,    // [B * 2 * D] (mg + mx or g_mg)
  off_rest: u32     // packed: pol_logits, val_pred, g_pol, g_val, gh, g_delta
};

@group(0) @binding(0) var<uniform> P: GnnParams;
@group(0) @binding(1) var<storage, read> topo: array<u32>;
@group(0) @binding(2) var<storage, read> ds_buf: array<u32>;
@group(0) @binding(3) var<storage, read_write> w_packed: array<vec4<u32>>;
@group(0) @binding(4) var<storage, read_write> w_val: array<i32>;
@group(0) @binding(5) var<storage, read_write> rem_buf: array<i32>;
@group(0) @binding(6) var<storage, read_write> act_buf: array<i32>;

// Topology layout inside topo[]:
//   0: off_e0_off, 1: off_e0_dst, 2: off_e1_off, 3: off_e1_dst,
//   4: off_re0_off, 5: off_re0_dst, 6: off_re1_off, 7: off_re1_dst
// Dataset layout per sample (sample_stride = N + 14 words, supports N <= 383):
//   0..N-1     : featMask[u]
//   N..N+11    : legalWords[0..11] (384-bit legal action mask: bit u = node u, bit N = pass)
//   N+12       : bestMove (0..N, or 0xFFFFFFFFu if unlabeled)
//   N+13       : bitcast<u32>(valTarget)

fn sample_idx_perm(s: u32) -> u32 {
  if (P.eval_mode != 0u) {
    return P.batch_offset + s;
  }
  let idx = P.batch_offset + s;
  // Prime Golden coprime strides guarantee 100% bijection over training splits
  let p_step = select(select(1597u, 28657u, (P.epoch % 3u) == 1u), 7919u, (P.epoch % 3u) == 2u);
  return (idx * p_step + P.epoch * 987u) % max(1u, P.ds_count);
}

fn ds_sample_base(samp_idx: u32) -> u32 {
  return samp_idx * (P.N + 14u);
}

fn ds_is_legal(sb: u32, m: u32) -> bool {
  let w_i = m >> 5u;
  if (w_i >= 12u) { return false; }
  return ((ds_buf[sb + P.N + w_i] >> (m & 31u)) & 1u) != 0u;
}

fn hop_w_base(hop_zero: u32) -> u32 {
  let layer = select(hop_zero, 0u, P.weight_tied != 0u);
  return P.off_w_mp + layer * P.mp_stride;
}

// Tail offsets inside act_buf starting at P.off_rest
fn off_pol_logits() -> u32 { return P.off_rest; }
fn off_val_pred() -> u32   { return P.off_rest + P.batch_size * (P.N + 1u); }
fn off_g_pol() -> u32      { return off_val_pred() + P.batch_size; }
fn off_g_val() -> u32      { return off_g_pol() + P.batch_size * (P.N + 1u); }
fn off_argmax() -> u32     { return off_g_val() + P.batch_size; }
fn off_gh() -> u32         { return off_argmax() + P.batch_size * P.D; }
fn off_g_delta() -> u32    { return off_gh() + (P.num_hops + 1u) * P.batch_size * P.N * P.D; }

fn h_idx(hop: u32, s: u32, u: u32, d: u32) -> u32 {
  return P.off_h + (((hop * P.batch_size + s) * P.N + u) * P.D + d);
}

fn dpre_idx(hop_zero: u32, s: u32, u: u32, d: u32) -> u32 {
  return P.off_dpre + (((hop_zero * P.batch_size + s) * P.N + u) * P.D + d);
}

fn gh_idx(hop: u32, s: u32, u: u32, d: u32) -> u32 {
  return off_gh() + (((hop * P.batch_size + s) * P.N + u) * P.D + d);
}

fn gdelta_idx(hop_zero: u32, s: u32, u: u32, d: u32) -> u32 {
  return off_g_delta() + (((hop_zero * P.batch_size + s) * P.N + u) * P.D + d);
}

fn apply_dirty_update(w_idx: u32, acc: i32, div_v: i32, cap_ord: i32) {
  if (acc == 0) { return; }
  let rem = rem_buf[w_idx] + acc;
  let qr = mwn_golden_divrem_i32(rem, max(1, div_v));
  let q = qr.x;
  if (q != 0) {
    rem_buf[w_idx] = qr.y;
    let step_ord = clamp(fib_ord_floor(abs(q)), 2, cap_ord);
    let dir = select(-1, 1, q > 0);
    let np = reshape_dirty_cell(w_packed[w_idx], dir, step_ord, P.max_weight_ord, P.dirty_slots);
    w_packed[w_idx] = np;
    w_val[w_idx] = eval_dirty_cell(np, P.dirty_slots);
  } else {
    rem_buf[w_idx] = rem;
  }
}
`,E=`
${T}

@compute @workgroup_size(64)
fn gnn_fwd_enc(@builtin(workgroup_id) wid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) {
  let s = wid.x;
  let u = wid.y;
  let d = lid.x;
  if (s >= P.batch_size || u >= P.N || d >= P.D) { return; }

  let samp = sample_idx_perm(s);
  let feat = ds_buf[ds_sample_base(samp) + u];
  var acc: i32 = w_val[P.off_b_in + d];
  let w_base = P.off_w_in + d * P.F_in;
  for (var f: u32 = 0u; f < P.F_in; f++) {
    if (((feat >> f) & 1u) != 0u) {
      acc += w_val[w_base + f];
    }
  }
  act_buf[h_idx(0u, s, u, d)] = clamp(acc, 0, 512);
}
`,D=`
${T}

@compute @workgroup_size(64)
fn gnn_pool(@builtin(workgroup_id) wid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) {
  let s = wid.x;
  let d = lid.x;
  if (s >= P.batch_size || d >= P.D) { return; }

  var sum_v: i32 = 0;
  var max_v: i32 = -1;
  var arg_u: u32 = 0u;
  for (var u: u32 = 0u; u < P.N; u++) {
    let v = act_buf[h_idx(P.cur_hop, s, u, d)];
    sum_v += v;
    if (v > max_v) {
      max_v = v;
      arg_u = u;
    }
  }
  let p_base = P.off_pool + s * (2u * P.D);
  act_buf[p_base + d] = sum_v / i32(max(1u, P.N));
  act_buf[p_base + P.D + d] = max(0, max_v);
  if (P.cur_hop == P.num_hops) {
    act_buf[off_argmax() + s * P.D + d] = i32(arg_u);
  }
}
`,O=`
${T}

var<workgroup> wg_h: array<i32, 64>;
var<workgroup> wg_m0: array<i32, 64>;
var<workgroup> wg_m1: array<i32, 64>;
var<workgroup> wg_mg: array<i32, 64>;

@compute @workgroup_size(64)
fn gnn_fwd_hop(@builtin(workgroup_id) wid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) {
  let s = wid.x;
  let u = wid.y;
  let d = lid.x;
  if (s >= P.batch_size || u >= P.N) { return; }

  let hop0 = P.cur_hop;
  if (d < P.D) {
    wg_h[d] = act_buf[h_idx(hop0, s, u, d)];
    wg_mg[d] = act_buf[P.off_pool + s * (2u * P.D) + d];

    let e0_off_base = topo[0];
    let e0_dst_base = topo[1];
    let e0_s = topo[e0_off_base + u];
    let e0_e = topo[e0_off_base + u + 1u];
    var s0: i32 = 0;
    for (var e: u32 = e0_s; e < e0_e; e++) {
      s0 += act_buf[h_idx(hop0, s, topo[e0_dst_base + e], d)];
    }
    wg_m0[d] = s0 >> 1u;

    let e1_off_base = topo[2];
    let e1_dst_base = topo[3];
    let e1_s = topo[e1_off_base + u];
    let e1_e = topo[e1_off_base + u + 1u];
    var s1: i32 = 0;
    for (var e: u32 = e1_s; e < e1_e; e++) {
      s1 += act_buf[h_idx(hop0, s, topo[e1_dst_base + e], d)];
    }
    wg_m1[d] = s1 >> 1u;
  }

  workgroupBarrier();

  if (d < P.D) {
    let wb = hop_w_base(hop0);
    let dd = P.D * P.D;
    let w_self_row = wb + d * P.D;
    let w_e0_row   = wb + dd + d * P.D;
    let w_e1_row   = wb + 2u * dd + d * P.D;
    let w_glob_row = wb + 3u * dd + d * P.D;
    let b_idx      = wb + 4u * dd + d;

    var acc: i32 = 0;
    for (var k: u32 = 0u; k < P.D; k++) {
      acc += w_val[w_self_row + k] * wg_h[k];
      acc += w_val[w_e0_row + k] * wg_m0[k];
      acc += w_val[w_e1_row + k] * wg_m1[k];
      acc += w_val[w_glob_row + k] * wg_mg[k];
    }
    let delta = (acc >> 8u) + w_val[b_idx];
    act_buf[dpre_idx(hop0, s, u, d)] = delta;
    act_buf[h_idx(hop0 + 1u, s, u, d)] = clamp(wg_h[d] + clamp(delta, -256, 256), 0, 512);
  }
}
`,k=`
${T}

var<workgroup> wg_red: array<i32, 64>;
var<workgroup> wg_pol: array<i32, 384>;
var<workgroup> wg_gpol: array<i32, 384>;
var<workgroup> wg_gval: i32;

@compute @workgroup_size(64)
fn gnn_head_loss(@builtin(workgroup_id) wid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) {
  let s = wid.x;
  let d = lid.x;
  if (s >= P.batch_size) { return; }

  let T = P.num_hops;
  let p_base = P.off_pool + s * (2u * P.D);
  let mg_d = act_buf[p_base + d];
  let mx_d = act_buf[p_base + P.D + d];

  // 1. Per-node policy logits for u = 0..N-1
  for (var u: u32 = 0u; u < P.N; u++) {
    let hv = act_buf[h_idx(T, s, u, d)];
    wg_red[d] = w_val[P.off_w_pol + d] * hv;
    workgroupBarrier();
    for (var st: u32 = 32u; st > 0u; st >>= 1u) {
      if (d < st) { wg_red[d] += wg_red[d + st]; }
      workgroupBarrier();
    }
    if (d == 0u) {
      let logit = (wg_red[0] >> 7u) + w_val[P.off_b_pol];
      wg_pol[u] = logit;
      act_buf[off_pol_logits() + s * (P.N + 1u) + u] = logit;
    }
    workgroupBarrier();
  }

  // 2. Global Pass logit (action N)
  wg_red[d] = w_val[P.off_w_pass + d] * mg_d;
  workgroupBarrier();
  for (var st: u32 = 32u; st > 0u; st >>= 1u) {
    if (d < st) { wg_red[d] += wg_red[d + st]; }
    workgroupBarrier();
  }
  if (d == 0u) {
    let pass_l = (wg_red[0] >> 7u) + w_val[P.off_b_pass];
    wg_pol[P.N] = pass_l;
    act_buf[off_pol_logits() + s * (P.N + 1u) + P.N] = pass_l;
  }
  workgroupBarrier();

  // 3. Global Value prediction (avg + max pool)
  wg_red[d] = w_val[P.off_w_val_avg + d] * mg_d + w_val[P.off_w_val_max + d] * mx_d;
  workgroupBarrier();
  for (var st: u32 = 32u; st > 0u; st >>= 1u) {
    if (d < st) { wg_red[d] += wg_red[d + st]; }
    workgroupBarrier();
  }
  if (d == 0u) {
    let v_pred = (wg_red[0] >> 7u) + w_val[P.off_b_val];
    act_buf[off_val_pred() + s] = v_pred;

    if (P.eval_mode == 0u) {
      let samp = sample_idx_perm(s);
      let sb = ds_sample_base(samp);
      let best_m = ds_buf[sb + P.N + 12u];
      let v_tgt = bitcast<i32>(ds_buf[sb + P.N + 13u]);

      for (var m: u32 = 0u; m <= P.N; m++) {
        wg_gpol[m] = 0;
      }

      // Zero-Sum Top-16 Hard-Negative Legal Hinge Loss (scale-invariant from 5x5 to 19x19)
      if (best_m <= P.N) {
        let l_tgt = wg_pol[best_m];
        var top_m: array<u32, 16>;
        var top_v: array<i32, 16>;
        var top_cnt: u32 = 0u;

        for (var m: u32 = 0u; m <= P.N; m++) {
          if (m == best_m || !ds_is_legal(sb, m)) { continue; }
          let viol = wg_pol[m] - (l_tgt - P.pol_margin);
          if (viol <= 0) { continue; }
          let push = clamp(viol, 1, 96);
          if (top_cnt < 16u) {
            top_m[top_cnt] = m;
            top_v[top_cnt] = push;
            top_cnt++;
          } else {
            var min_i: u32 = 0u;
            var min_v: i32 = top_v[0];
            for (var j: u32 = 1u; j < 16u; j++) {
              if (top_v[j] < min_v) { min_v = top_v[j]; min_i = j; }
            }
            if (push > min_v) {
              top_m[min_i] = m;
              top_v[min_i] = push;
            }
          }
        }

        var sum_push: i32 = 0;
        for (var j: u32 = 0u; j < top_cnt; j++) {
          let p_scaled = max(1, (top_v[j] * 4) / i32(max(4u, top_cnt)));
          wg_gpol[top_m[j]] = -p_scaled;
          sum_push += p_scaled;
        }
        wg_gpol[best_m] = sum_push;
      }

      for (var m: u32 = 0u; m <= P.N; m++) {
        act_buf[off_g_pol() + s * (P.N + 1u) + m] = wg_gpol[m];
      }

      // Signed score + Win/Loss margin loss
      let diff = v_tgt - v_pred;
      let wrong_sign = (v_tgt > 0 && v_pred <= 0) || (v_tgt < 0 && v_pred >= 0);
      var gv: i32 = 0;
      if (wrong_sign) {
        gv = clamp(diff * 2, -384, 384);
        if (gv == 0) { gv = select(-64, 64, v_tgt > 0); }
      } else if (abs(diff) > 16) {
        gv = clamp(diff, -256, 256);
      }
      gv = clamp(gv * P.val_weight, -512, 512);
      wg_gval = gv;
      act_buf[off_g_val() + s] = gv;
    }
  }
  workgroupBarrier();

  // 4. Seed top hidden gradient gh[T, s, u, d] across all N nodes
  if (P.eval_mode == 0u) {
    let w_pol_d = w_val[P.off_w_pol + d];
    let w_pass_d = w_val[P.off_w_pass + d];
    let w_va_d = w_val[P.off_w_val_avg + d];
    let w_vm_d = w_val[P.off_w_val_max + d];
    let g_pass = wg_gpol[P.N];
    let gv = wg_gval;
    let arg_u = u32(act_buf[off_argmax() + s * P.D + d]);
    let n_i = i32(max(1u, P.N));
    let shared_term = (g_pass * w_pass_d + gv * w_va_d) / n_i;

    for (var u: u32 = 0u; u < P.N; u++) {
      let gp = wg_gpol[u] * w_pol_d;
      let gm = select(0, gv * w_vm_d, u == arg_u);
      act_buf[gh_idx(T, s, u, d)] = clamp((gp + shared_term + gm) >> 6u, -512, 512);
    }
  }
}
`,ee=`
${T}

@compute @workgroup_size(64)
fn gnn_bwd_prep(@builtin(workgroup_id) wid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) {
  let s = wid.x;
  let d = lid.x;
  if (s >= P.batch_size || d >= P.D) { return; }

  let hop0 = P.cur_hop;
  var sum_gd: i32 = 0;
  for (var u: u32 = 0u; u < P.N; u++) {
    let h_out = act_buf[h_idx(hop0 + 1u, s, u, d)];
    let gh_in = act_buf[gh_idx(hop0 + 1u, s, u, d)];
    let gh_gate = select(0, gh_in, h_out > 0 && h_out < 512);
    let dp = act_buf[dpre_idx(hop0, s, u, d)];
    let gd = select(0, gh_gate, dp > -256 && dp < 256);
    act_buf[gdelta_idx(hop0, s, u, d)] = gd;
    sum_gd += gd;
  }
  act_buf[P.off_pool + s * (2u * P.D) + d] = sum_gd / i32(max(1u, P.N));
}
`,te=`
${T}

var<workgroup> wg_gd: array<i32, 64>;
var<workgroup> wg_ge0: array<i32, 64>;
var<workgroup> wg_ge1: array<i32, 64>;
var<workgroup> wg_gg: array<i32, 64>;

@compute @workgroup_size(64)
fn gnn_bwd_hop(@builtin(workgroup_id) wid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) {
  let s = wid.x;
  let u = wid.y;
  let k = lid.x;
  if (s >= P.batch_size || u >= P.N) { return; }

  let hop0 = P.cur_hop;
  if (k < P.D) {
    wg_gd[k] = act_buf[gdelta_idx(hop0, s, u, k)];
    wg_gg[k] = act_buf[P.off_pool + s * (2u * P.D) + k];

    // Reverse type-0 edges
    let re0_off_base = topo[4];
    let re0_dst_base = topo[5];
    let re0_s = topo[re0_off_base + u];
    let re0_e = topo[re0_off_base + u + 1u];
    var s0: i32 = 0;
    for (var e: u32 = re0_s; e < re0_e; e++) {
      s0 += act_buf[gdelta_idx(hop0, s, topo[re0_dst_base + e], k)];
    }
    wg_ge0[k] = s0 >> 1u;

    // Reverse type-1 edges
    let re1_off_base = topo[6];
    let re1_dst_base = topo[7];
    let re1_s = topo[re1_off_base + u];
    let re1_e = topo[re1_off_base + u + 1u];
    var s1: i32 = 0;
    for (var e: u32 = re1_s; e < re1_e; e++) {
      s1 += act_buf[gdelta_idx(hop0, s, topo[re1_dst_base + e], k)];
    }
    wg_ge1[k] = s1 >> 1u;
  }

  workgroupBarrier();

  if (k < P.D) {
    let wb = hop_w_base(hop0);
    let dd = P.D * P.D;
    var acc: i32 = 0;
    for (var d: u32 = 0u; d < P.D; d++) {
      acc += w_val[wb + d * P.D + k] * wg_gd[d];
      acc += w_val[wb + dd + d * P.D + k] * wg_ge0[d];
      acc += w_val[wb + 2u * dd + d * P.D + k] * wg_ge1[d];
      acc += w_val[wb + 3u * dd + d * P.D + k] * wg_gg[d];
    }

    let h_out = act_buf[h_idx(hop0 + 1u, s, u, k)];
    let gh_skip = select(0, act_buf[gh_idx(hop0 + 1u, s, u, k)], h_out > 0 && h_out < 512);
    act_buf[gh_idx(hop0, s, u, k)] = clamp(gh_skip + (acc >> 8u), -512, 512);
  }
}
`,A=`
${T}

@compute @workgroup_size(64)
fn gnn_upd_heads_in(@builtin(global_invocation_id) gid: vec3<u32>) {
  let tid = gid.x;
  let T = P.num_hops;

  // 1. Update 4 head weight vectors [0..D-1]: W_pol, W_pass, W_val_avg, W_val_max
  if (tid < P.D) {
    let d = tid;
    var acc_pol: i32 = 0;
    var acc_pass: i32 = 0;
    var acc_va: i32 = 0;
    var acc_vm: i32 = 0;
    let n_i = i32(max(1u, P.N));

    for (var s: u32 = 0u; s < P.batch_size; s++) {
      var sum_h: i32 = 0;
      var max_h: i32 = -1;
      for (var u: u32 = 0u; u < P.N; u++) {
        let hv = act_buf[h_idx(T, s, u, d)];
        sum_h += hv;
        if (hv > max_h) { max_h = hv; }
        let gp = act_buf[off_g_pol() + s * (P.N + 1u) + u];
        if (gp != 0) {
          acc_pol += (gp * hv) >> 4u;
        }
      }
      let mg_d = sum_h / n_i;
      let mx_d = max(0, max_h);
      let g_pass = act_buf[off_g_pol() + s * (P.N + 1u) + P.N];
      let gv = act_buf[off_g_val() + s];
      if (g_pass != 0) { acc_pass += (g_pass * mg_d) >> 4u; }
      if (gv != 0) {
        acc_va += (gv * mg_d) >> 4u;
        acc_vm += (gv * mx_d) >> 4u;
      }
    }

    apply_dirty_update(P.off_w_pol + d, acc_pol, P.div_head, P.cap_head);
    apply_dirty_update(P.off_w_pass + d, acc_pass, P.div_head, P.cap_head);
    apply_dirty_update(P.off_w_val_avg + d, acc_va, P.div_head, P.cap_head);
    apply_dirty_update(P.off_w_val_max + d, acc_vm, P.div_head, P.cap_head);

    // 2. Update Input Encoder W_in[d, f] and b_in[d]
    var acc_bin: i32 = 0;
    for (var f: u32 = 0u; f < P.F_in; f++) {
      var acc_win: i32 = 0;
      for (var s: u32 = 0u; s < P.batch_size; s++) {
        let samp = sample_idx_perm(s);
        let sb = ds_sample_base(samp);
        for (var u: u32 = 0u; u < P.N; u++) {
          let h0 = act_buf[h_idx(0u, s, u, d)];
          if (h0 <= 0 || h0 >= 512) { continue; }
          let g0 = act_buf[gh_idx(0u, s, u, d)];
          if (g0 == 0) { continue; }
          if (f == 0u) { acc_bin += g0; }
          if (((ds_buf[sb + u] >> f) & 1u) != 0u) {
            acc_win += g0;
          }
        }
      }
      apply_dirty_update(P.off_w_in + d * P.F_in + f, acc_win, P.div_in, P.cap_in);
    }
    apply_dirty_update(P.off_b_in + d, acc_bin, max(8, P.div_in), P.cap_in);
  }

  // 3. Head scalar biases (b_pol, b_pass, b_val) on thread 0
  if (tid == 0u) {
    var acc_bpol: i32 = 0;
    var acc_bpass: i32 = 0;
    var acc_bval: i32 = 0;
    for (var s: u32 = 0u; s < P.batch_size; s++) {
      for (var u: u32 = 0u; u < P.N; u++) {
        acc_bpol += act_buf[off_g_pol() + s * (P.N + 1u) + u];
      }
      acc_bpass += act_buf[off_g_pol() + s * (P.N + 1u) + P.N];
      acc_bval += act_buf[off_g_val() + s];
    }
    apply_dirty_update(P.off_b_pol, acc_bpol, max(8, P.div_head >> 2u), P.cap_head);
    apply_dirty_update(P.off_b_pass, acc_bpass, max(8, P.div_head >> 2u), P.cap_head);
    apply_dirty_update(P.off_b_val, acc_bval, max(8, P.div_head >> 2u), P.cap_head);
  }
}
`,j=`
${T}

@compute @workgroup_size(64)
fn gnn_upd_mp(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  let dd = P.D * P.D;
  let num_layers = select(P.num_hops, 1u, P.weight_tied != 0u);
  let total_cells = num_layers * P.mp_stride;
  if (idx >= total_cells) { return; }

  let layer = idx / P.mp_stride;
  let local_i = idx % P.mp_stride;
  let w_idx = P.off_w_mp + idx;

  let h_start = select(layer, 0u, P.weight_tied != 0u);
  let h_end = select(layer + 1u, P.num_hops, P.weight_tied != 0u);
  let n_i = i32(max(1u, P.N));
  let e0_off_base = topo[0];
  let e0_dst_base = topo[1];
  let e1_off_base = topo[2];
  let e1_dst_base = topo[3];

  var acc: i32 = 0;

  if (local_i >= 4u * dd) {
    // Bias b_mp[d]
    let d = local_i - 4u * dd;
    for (var hop0: u32 = h_start; hop0 < h_end; hop0++) {
      for (var s: u32 = 0u; s < P.batch_size; s++) {
        for (var u: u32 = 0u; u < P.N; u++) {
          acc += act_buf[gdelta_idx(hop0, s, u, d)];
        }
      }
    }
    apply_dirty_update(w_idx, acc, max(8, P.div_mp >> 2u), P.cap_mp);
    return;
  }

  let mat_kind = local_i / dd; // 0 = self, 1 = e0, 2 = e1, 3 = glob
  let rem_m = local_i % dd;
  let d = rem_m / P.D;
  let k = rem_m % P.D;

  for (var hop0: u32 = h_start; hop0 < h_end; hop0++) {
    for (var s: u32 = 0u; s < P.batch_size; s++) {
      if (mat_kind == 3u) {
        var sum_hk: i32 = 0;
        var sum_gd: i32 = 0;
        for (var u: u32 = 0u; u < P.N; u++) {
          sum_hk += act_buf[h_idx(hop0, s, u, k)];
          sum_gd += act_buf[gdelta_idx(hop0, s, u, d)];
        }
        let mg_k = sum_hk / n_i;
        acc += (sum_gd * mg_k) >> 5u;
      } else {
        for (var u: u32 = 0u; u < P.N; u++) {
          let gd = act_buf[gdelta_idx(hop0, s, u, d)];
          if (gd == 0) { continue; }
          var xk: i32 = 0;
          if (mat_kind == 0u) {
            xk = act_buf[h_idx(hop0, s, u, k)];
          } else if (mat_kind == 1u) {
            let e_s = topo[e0_off_base + u];
            let e_e = topo[e0_off_base + u + 1u];
            var sm: i32 = 0;
            for (var e: u32 = e_s; e < e_e; e++) {
              sm += act_buf[h_idx(hop0, s, topo[e0_dst_base + e], k)];
            }
            xk = sm >> 1u;
          } else {
            let e_s = topo[e1_off_base + u];
            let e_e = topo[e1_off_base + u + 1u];
            var sm: i32 = 0;
            for (var e: u32 = e_s; e < e_e; e++) {
              sm += act_buf[h_idx(hop0, s, topo[e1_dst_base + e], k)];
            }
            xk = sm >> 1u;
          }
          acc += (gd * xk) >> 5u;
        }
      }
    }
  }

  let eff_div = select(P.div_mp, P.div_mp * i32(P.num_hops), P.weight_tied != 0u);
  apply_dirty_update(w_idx, acc, eff_div, P.cap_mp);
}
`;function M(e,t,n){let r=(t,n=!1)=>{let r=Array.from({length:e},()=>[]);for(let[e,i]of t)n?r[i].push(e):r[e].push(i);let i=new Uint32Array(e+1),a=0;for(let t=0;t<e;t++)i[t]=a,a+=r[t].length;i[e]=a;let o=new Uint32Array(a),s=0;for(let t=0;t<e;t++)for(let e of r[t])o[s++]=e>>>0;return{off:i,dst:o}},i=r(t,!1),a=r(n,!1),o=r(t,!0),s=r(n,!0),c=8+i.off.length+i.dst.length+a.off.length+a.dst.length+o.off.length+o.dst.length+s.off.length+s.dst.length,l=new Uint32Array(Math.max(16,c)),u=8;return l[0]=u,l.set(i.off,u),u+=i.off.length,l[1]=u,l.set(i.dst,u),u+=i.dst.length,l[2]=u,l.set(a.off,u),u+=a.off.length,l[3]=u,l.set(a.dst,u),u+=a.dst.length,l[4]=u,l.set(o.off,u),u+=o.off.length,l[5]=u,l.set(o.dst,u),u+=o.dst.length,l[6]=u,l.set(s.off,u),u+=s.off.length,l[7]=u,l.set(s.dst,u),u+=s.dst.length,l}function N(e,t){let n=t+14,r=new Uint32Array(Math.max(4,e.length*n)),i=new Int32Array(r.buffer);for(let a=0;a<e.length;a++){let o=e[a],s=a*n;for(let e=0;e<t;e++)r[s+e]=o.featMasks[e]>>>0;if(o.legalWords&&o.legalWords.length>0){let e=Math.min(12,o.legalWords.length);for(let n=0;n<e;n++)r[s+t+n]=o.legalWords[n]>>>0}else if(o.legalMask!==void 0)r[s+t]=o.legalMask>>>0;else for(let e=0;e<=t&&e<384;e++)r[s+t+(e>>5)]=(r[s+t+(e>>5)]|1<<(e&31))>>>0;r[s+t+12]=(o.bestMove===void 0?4294967295:o.bestMove)>>>0,i[s+t+13]=(o.valTarget??0)|0}return r}function P(e,t){if(e.legalWords){let n=t>>5;return n>=e.legalWords.length?!1:(e.legalWords[n]>>>(t&31)&1)!=0}return e.legalMask===void 0?!0:t>=32||(e.legalMask>>>t&1)!=0}var F=class e{constructor(e,t={}){this.device=e,this.config={...S,...t},this._pipelines=null,this._bgl=null,this._buffers={},this._layout=null,this._snapPacked=null,this._snapVal=null}async initPipelines(){if(this._pipelines)return;let e=this.device;this._bgl=e.createBindGroupLayout({entries:[{binding:0,visibility:GPUShaderStage.COMPUTE,buffer:{type:`uniform`,hasDynamicOffset:!0}},{binding:1,visibility:GPUShaderStage.COMPUTE,buffer:{type:`read-only-storage`}},{binding:2,visibility:GPUShaderStage.COMPUTE,buffer:{type:`read-only-storage`}},{binding:3,visibility:GPUShaderStage.COMPUTE,buffer:{type:`storage`}},{binding:4,visibility:GPUShaderStage.COMPUTE,buffer:{type:`storage`}},{binding:5,visibility:GPUShaderStage.COMPUTE,buffer:{type:`storage`}},{binding:6,visibility:GPUShaderStage.COMPUTE,buffer:{type:`storage`}}]});let t=e.createPipelineLayout({bindGroupLayouts:[this._bgl]}),n=async(n,r)=>{let i=e.createShaderModule({code:n}),a=(await i.getCompilationInfo()).messages.filter(e=>e.type===`error`);if(a.length>0)throw Error(`GoldenGraphWebGPU WGSL (${r}) failed:\n${a.map(e=>`L${e.lineNum}: ${e.message}`).join(`
`)}`);return e.createComputePipelineAsync({layout:t,compute:{module:i,entryPoint:r}})},[r,i,a,o,s,c,l,u]=await Promise.all([n(E,`gnn_fwd_enc`),n(D,`gnn_pool`),n(O,`gnn_fwd_hop`),n(k,`gnn_head_loss`),n(ee,`gnn_bwd_prep`),n(te,`gnn_bwd_hop`),n(A,`gnn_upd_heads_in`),n(j,`gnn_upd_mp`)]);this._pipelines={fwdEnc:r,pool:i,fwdHop:a,headLoss:o,bwdPrep:s,bwdHop:c,updHeadsIn:l,updMp:u}}_computeActLayout(e,t,n,r,i=null){let a=(4*n+2)*e*t+2*(e+1)+3*t+2,o=Math.max(r,Math.floor(90*1024*1024/(a*4))),s=Math.max(r,Math.min(o,i??(e>120?32:256))),c=s,l=0,u=l;l+=(n+1)*c*e*t;let d=l;l+=n*c*e*t;let f=l;l+=c*2*t;let p=l;return{evalChunk:s,offH:u,offDpre:d,offPool:f,offRest:p,totalActWords:p+(c*(e+1)+c+c*(e+1)+c+c*t+(n+1)*c*e*t+n*c*e*t)}}setup(e,t,n,r,i={}){this.config={...this.config,...i},this.releaseBuffers();let a=this.device,o=this.config,s=e.numNodes|0;if(s>383)throw Error(`GoldenGraphWebGPU: numNodes=${s} exceeds 383-node workgroup head capacity`);let c=o.numNodeFeatures|0,l=Math.max(1,Math.min(8,o.numHops|0)),u=+!!o.weightTied,d=u?1:l,f=Math.max(1,o.batchSize|0),p=0,m=p;p+=64*c;let h=p;p+=64;let g=16448,_=p;p+=d*g;let v=p;p+=64;let b=p;p+=1;let x=p;p+=64;let S=p;p+=1;let T=p;p+=64;let E=p;p+=64;let D=p;p+=1;let O=p,k=this._computeActLayout(s,64,l,f,o.maxEvalChunk??null);this._layout={N:s,F_in:c,D:64,numHops:l,weightTied:u,numLayers:d,B:f,offWIn:m,offBIn:h,offWMp:_,mpStride:g,offWPol:v,offBPol:b,offWPass:x,offBPass:S,offWValAvg:T,offWValMax:E,offBVal:D,totalWeights:O,...k};let ee=new Uint32Array(O*4),te=new Int32Array(O),A=(o.seed|0)*2654435761>>>0,j=()=>{A=A+2654435769>>>0;let e=A;return e=Math.imul(e^e>>>16,2246822507)>>>0,e=Math.imul(e^e>>>13,3266489909)>>>0,(e^e>>>16)>>>0},P=(e,t,n=2)=>{if(j()%n!==0)return;let r=t[j()%t.length],i=j()&1?-1:1,a=i>0?1:2;ee[e*4]=(a<<20|r&31)>>>0,te[e]=i*y[r]};for(let e=m;e<h;e++)P(e,[5,6,7],2);for(let e=0;e<d;e++){let t=_+e*g;for(let e=0;e<256*64;e++)P(t+e,[3,4,5],3)}for(let e=v;e<v+64;e++)P(e,[4,5,6],2);for(let e=x;e<x+64;e++)P(e,[4,5,6],2);for(let e=T;e<T+64;e++)P(e,[4,5,6],2);for(let e=E;e<E+64;e++)P(e,[4,5,6],2);let F=M(s,e.edgesType0,e.edgesType1),ne=(e,t)=>{let n=a.createBuffer({size:Math.max(16,e.byteLength),usage:t});return a.queue.writeBuffer(n,0,e),n},re=ne(F,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST),ie=ne(ee,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST|GPUBufferUsage.COPY_SRC),ae=ne(te,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST|GPUBufferUsage.COPY_SRC),I=a.createBuffer({size:Math.max(16,O*4),usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST}),L=a.createBuffer({size:Math.max(16,k.totalActWords*4),usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST}),oe=a.createBuffer({size:40*w,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST}),se=ne(N(t,s),GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST),ce=ne(N(n,s),GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST),le=ne(N(r,s),GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST),ue=e=>a.createBindGroup({layout:this._bgl,entries:[{binding:0,resource:{buffer:oe,offset:0,size:C*4}},{binding:1,resource:{buffer:re}},{binding:2,resource:{buffer:e}},{binding:3,resource:{buffer:ie}},{binding:4,resource:{buffer:ae}},{binding:5,resource:{buffer:I}},{binding:6,resource:{buffer:L}}]});this._trainSamples=t,this._valSamples=n,this._testSamples=r,this._buffers={topoBuf:re,wPackedBuf:ie,wValBuf:ae,remBuf:I,actBuf:L,paramsRingBuf:oe,dsTrainBuf:se,dsValBuf:ce,dsTestBuf:le,bgTrain:ue(se),bgVal:ue(ce),bgTest:ue(le),makeBg:ue}}swapTopologyAndDatasets(e,t,n,r,i={}){if(!this._buffers?.wPackedBuf||!this._layout)return this.setup(e,t,n,r,i);let a=this.device;this.config={...this.config,...i};let o=this.config,s=e.numNodes|0;if(s>383)throw Error(`GoldenGraphWebGPU: numNodes=${s} exceeds 383-node capacity`);let c=this._layout,l=o.weightTied?Math.max(1,Math.min(8,o.numHops|0)):c.numHops,u=Math.max(1,o.batchSize|0),d=this._computeActLayout(s,c.D,l,u,o.maxEvalChunk??null),f=this._buffers;for(let e of[`topoBuf`,`actBuf`,`dsTrainBuf`,`dsValBuf`,`dsTestBuf`,`inferDsBuf`,`readPolBuf`,`readValBuf`])f[e]?.destroy&&f[e].destroy(),f[e]=null;f.bgInfer=null,a.queue.writeBuffer(f.remBuf,0,new Int32Array(c.totalWeights));let p=(e,t)=>{let n=a.createBuffer({size:Math.max(16,e.byteLength),usage:t});return a.queue.writeBuffer(n,0,e),n},m=p(M(s,e.edgesType0,e.edgesType1),GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST),h=a.createBuffer({size:Math.max(16,d.totalActWords*4),usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST}),g=p(N(t,s),GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST),_=p(N(n,s),GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST),v=p(N(r,s),GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST),y=e=>a.createBindGroup({layout:this._bgl,entries:[{binding:0,resource:{buffer:f.paramsRingBuf,offset:0,size:C*4}},{binding:1,resource:{buffer:m}},{binding:2,resource:{buffer:e}},{binding:3,resource:{buffer:f.wPackedBuf}},{binding:4,resource:{buffer:f.wValBuf}},{binding:5,resource:{buffer:f.remBuf}},{binding:6,resource:{buffer:h}}]});this._layout={...c,N:s,numHops:l,B:u,...d},this._trainSamples=t,this._valSamples=n,this._testSamples=r,this._buffers={...f,topoBuf:m,actBuf:h,dsTrainBuf:g,dsValBuf:_,dsTestBuf:v,inferDsBuf:null,bgInfer:null,readPolBuf:null,readValBuf:null,bgTrain:y(g),bgVal:y(_),bgTest:y(v),makeBg:y}}_writeParamsSlot(e,t,n){let r=this._layout,i=this.config,a=t*w/4,o=new Int32Array(e.buffer);e[a+0]=r.N,e[a+1]=r.F_in,e[a+2]=r.D,e[a+3]=r.numHops,e[a+4]=r.weightTied,e[a+5]=n.batchSize,e[a+6]=n.batchOffset,e[a+7]=n.dsCount,e[a+8]=n.epoch,e[a+9]=+!!n.evalMode,e[a+10]=n.curHop??0,o[a+11]=i.polMargin|0,o[a+12]=i.valWeight|0,e[a+13]=i.dirtySlots|0,o[a+14]=i.maxWeightOrd|0,o[a+15]=n.divHead,o[a+16]=n.divMp,o[a+17]=n.divIn,o[a+18]=n.capHead,o[a+19]=n.capMp,o[a+20]=n.capIn,e[a+21]=r.offWIn,e[a+22]=r.offBIn,e[a+23]=r.offWMp,e[a+24]=r.mpStride,e[a+25]=r.offWPol,e[a+26]=r.offBPol,e[a+27]=r.offWPass,e[a+28]=r.offBPass,e[a+29]=r.offWValAvg,e[a+30]=r.offWValMax,e[a+31]=r.offBVal,e[a+32]=r.offH,e[a+33]=r.offDpre,e[a+34]=r.offPool,e[a+35]=r.offRest}async trainEpoch(e,{totalEpochs:t=20}={}){let n=this.device,r=this._layout,i=this.config,a=this._pipelines,o=this._buffers,s=this._trainSamples.length,c=e>Math.floor(t*2/3)?2:+(e>Math.floor(t/3)),l=Math.max(1,Math.round(r.B*r.N/1600)),u=y[Math.min(28,i.gradDivHeadOrd+c)],d=y[Math.min(28,i.gradDivMpOrd+c)]*l,f=y[Math.min(28,i.gradDivInOrd+c)]*l,p=Math.max(2,i.stepCapHead-+(c===2)),m=Math.max(2,i.stepCapMp-+(c===2)),h=Math.max(2,i.stepCapIn-+(c===2)),g=r.numLayers*r.mpStride,_=Math.ceil(g/64),v=Math.ceil(s/r.B),b=new Uint32Array(40*w/4);for(let t=0;t<v;t++){let i=t*r.B,c=Math.min(r.B,s-i),l=0,g={batchSize:c,batchOffset:i,dsCount:s,epoch:e,evalMode:!1,divHead:u,divMp:d,divIn:f,capHead:p,capMp:m,capIn:h},v=l++;this._writeParamsSlot(b,v,{...g,curHop:0});let y=[],x=[];for(let e=0;e<r.numHops;e++){let t=l++;this._writeParamsSlot(b,t,{...g,curHop:e}),y.push(t),x.push(t)}let S=l++;this._writeParamsSlot(b,S,{...g,curHop:r.numHops});let C=[];for(let e=r.numHops-1;e>=0;e--){let t=l++;this._writeParamsSlot(b,t,{...g,curHop:e}),C.push({hop0:e,slot:t})}n.queue.writeBuffer(o.paramsRingBuf,0,b.subarray(0,l*w/4));let T=n.createCommandEncoder(),E=T.beginComputePass();E.setBindGroup(0,o.bgTrain,[v*w]),E.setPipeline(a.fwdEnc),E.dispatchWorkgroups(c,r.N);for(let e=0;e<r.numHops;e++)E.setBindGroup(0,o.bgTrain,[y[e]*w]),E.setPipeline(a.pool),E.dispatchWorkgroups(c),E.setPipeline(a.fwdHop),E.dispatchWorkgroups(c,r.N);E.setBindGroup(0,o.bgTrain,[S*w]),E.setPipeline(a.pool),E.dispatchWorkgroups(c),E.setPipeline(a.headLoss),E.dispatchWorkgroups(c);for(let e of C)E.setBindGroup(0,o.bgTrain,[e.slot*w]),E.setPipeline(a.bwdPrep),E.dispatchWorkgroups(c),E.setPipeline(a.bwdHop),E.dispatchWorkgroups(c,r.N);E.setBindGroup(0,o.bgTrain,[v*w]),E.setPipeline(a.updHeadsIn),E.dispatchWorkgroups(1),E.setPipeline(a.updMp),E.dispatchWorkgroups(_),E.end(),n.queue.submit([T.finish()])}await n.queue.onSubmittedWorkDone()}applyHyperparams(e={}){for(let t of[`polMargin`,`valWeight`,`gradDivHeadOrd`,`gradDivMpOrd`,`gradDivInOrd`,`stepCapHead`,`stepCapMp`,`stepCapIn`,`dirtySlots`,`maxWeightOrd`])e[t]!==void 0&&(this.config[t]=e[t])}async inferBatch(e){let t=this.device,n=this._layout,r=this._buffers,i=e.length;if(i===0)return{polLogitsFlat:new Int32Array,valPreds:new Int32Array,inferMs:0};let a=N(e,n.N),o=Math.max(16,a.byteLength+15&-16);return(!r.inferDsBuf||r.inferDsBuf.size<o)&&(r.inferDsBuf?.destroy&&r.inferDsBuf.destroy(),r.inferDsBuf=t.createBuffer({size:o,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST}),r.bgInfer=r.makeBg(r.inferDsBuf)),t.queue.writeBuffer(r.inferDsBuf,0,a),this._runEvalPass(r.bgInfer,i)}async evaluateBatch(e){return this.inferBatch(e)}async evaluate(e=`test`){let t=e===`train`?this._trainSamples:e===`val`?this._valSamples:this._testSamples,n=e===`train`?this._buffers.bgTrain:e===`val`?this._buffers.bgVal:this._buffers.bgTest,{polLogitsFlat:r,valPreds:i,inferMs:a}=await this._runEvalPass(n,t.length),o=this._layout.N,s=o+1,c=0,l=0,u=0,d=0,f=0,p=0;for(let e=0;e<t.length;e++){let n=t[e],a=i[e];a>0===n.blackWins&&c++;let m=Math.round(a/28);if(l+=Math.abs(m-n.scoreHalfPts),n.bestMove<=o){p++;let t=e*s,i=[];for(let e=0;e<=o;e++)P(n,e)&&i.push({m:e,sc:r[t+e]});i.sort((e,t)=>t.sc-e.sc||e.m-t.m),i[0]?.m===n.bestMove&&u++,i.slice(0,3).some(e=>e.m===n.bestMove)&&d++,i.slice(0,5).some(e=>e.m===n.bestMove)&&f++}}let m=Math.max(1,t.length),h=Math.max(1,p);return{winAcc:+(c*100/m).toFixed(2),scoreMaeHalfPts:+(l/m).toFixed(2),top1Acc:+(u*100/h).toFixed(2),top3Acc:+(d*100/h).toFixed(2),top5Acc:+(f*100/h).toFixed(2),polLogitsFlat:r,valPreds:i,inferMs:a}}async _runEvalPass(e,t){let n=this.device,r=this._layout,i=this._pipelines,a=this._buffers,o=r.N+1,s=r.evalChunk,c=new Int32Array(t*o),l=new Int32Array(t),u=Math.max(16,s*o*4),d=Math.max(16,s*4);(!a.readPolBuf||a.readPolBuf.size<u)&&(a.readPolBuf?.destroy&&a.readPolBuf.destroy(),a.readPolBuf=n.createBuffer({size:u,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ})),(!a.readValBuf||a.readValBuf.size<d)&&(a.readValBuf?.destroy&&a.readValBuf.destroy(),a.readValBuf=n.createBuffer({size:d,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ}));let f=a.readPolBuf,p=a.readValBuf;this._evalRingHost||=new Uint32Array(32*w/4);let m=this._evalRingHost,h=performance.now();for(let u=0;u<t;u+=s){let d=Math.min(s,t-u),h=0,g={batchSize:d,batchOffset:u,dsCount:t,epoch:1,evalMode:!0,divHead:610,divMp:987,divIn:610,capHead:2,capMp:2,capIn:2},_=h++;this._writeParamsSlot(m,_,{...g,curHop:0});let v=[];for(let e=0;e<r.numHops;e++){let t=h++;this._writeParamsSlot(m,t,{...g,curHop:e}),v.push(t)}let y=h++;this._writeParamsSlot(m,y,{...g,curHop:r.numHops}),n.queue.writeBuffer(a.paramsRingBuf,0,m.subarray(0,h*w/4));let b=n.createCommandEncoder(),x=b.beginComputePass();x.setBindGroup(0,e,[_*w]),x.setPipeline(i.fwdEnc),x.dispatchWorkgroups(d,r.N);for(let t=0;t<r.numHops;t++)x.setBindGroup(0,e,[v[t]*w]),x.setPipeline(i.pool),x.dispatchWorkgroups(d),x.setPipeline(i.fwdHop),x.dispatchWorkgroups(d,r.N);x.setBindGroup(0,e,[y*w]),x.setPipeline(i.pool),x.dispatchWorkgroups(d),x.setPipeline(i.headLoss),x.dispatchWorkgroups(d),x.end();let S=r.offRest*4,C=(r.offRest+d*o)*4;b.copyBufferToBuffer(a.actBuf,S,f,0,d*o*4),b.copyBufferToBuffer(a.actBuf,C,p,0,d*4),n.queue.submit([b.finish()]),await Promise.all([f.mapAsync(GPUMapMode.READ),p.mapAsync(GPUMapMode.READ)]),c.set(new Int32Array(f.getMappedRange(0,d*o*4)),u*o),l.set(new Int32Array(p.getMappedRange(0,d*4)),u),f.unmap(),p.unmap()}return{polLogitsFlat:c,valPreds:l,inferMs:performance.now()-h}}async swapTopologyInference(e,t={}){return this.swapTopologyAndDatasets(e,[],[],[],{batchSize:Math.min(this.config.batchSize??16,16),...t})}async snapshotBestWeights(){let e=this.device,t=this._buffers;this._snapPacked||(this._snapPacked=e.createBuffer({size:t.wPackedBuf.size,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.COPY_SRC}),this._snapVal=e.createBuffer({size:t.wValBuf.size,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.COPY_SRC}));let n=e.createCommandEncoder();n.copyBufferToBuffer(t.wPackedBuf,0,this._snapPacked,0,t.wPackedBuf.size),n.copyBufferToBuffer(t.wValBuf,0,this._snapVal,0,t.wValBuf.size),e.queue.submit([n.finish()]),await e.queue.onSubmittedWorkDone()}async restoreBestWeights(){if(!this._snapPacked||!this._snapVal)return;let e=this.device,t=this._buffers,n=e.createCommandEncoder();n.copyBufferToBuffer(this._snapPacked,0,t.wPackedBuf,0,t.wPackedBuf.size),n.copyBufferToBuffer(this._snapVal,0,t.wValBuf,0,t.wValBuf.size),e.queue.submit([n.finish()]),await e.queue.onSubmittedWorkDone()}async exportCheckpoint(e={}){if(!this._buffers?.wPackedBuf||!this._layout)throw Error(`GoldenGraphWebGPU.exportCheckpoint: engine is not initialized`);let t=this.device,n=this._buffers,r=this._layout,i=this.config,a=t.createBuffer({size:n.wPackedBuf.size,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ}),o=t.createBuffer({size:n.wValBuf.size,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ}),s=t.createCommandEncoder();s.copyBufferToBuffer(n.wPackedBuf,0,a,0,n.wPackedBuf.size),s.copyBufferToBuffer(n.wValBuf,0,o,0,n.wValBuf.size),t.queue.submit([s.finish()]),await Promise.all([a.mapAsync(GPUMapMode.READ),o.mapAsync(GPUMapMode.READ)]);let c=new Uint32Array(a.getMappedRange(0,r.totalWeights*16).slice(0)),l=new Int32Array(o.getMappedRange(0,r.totalWeights*4).slice(0));a.unmap(),o.unmap(),a.destroy(),o.destroy();let u=0,d=0,f=0,p=Math.max(2,Math.min(16,i.dirtySlots|0));for(let e=0;e<r.totalWeights;e++){let t=l[e];if(t!==0){u++;let e=Math.abs(t);e>d&&(d=e)}let n=e*4;for(let e=0;e<p;e++)(c[n+(e>>2)]>>>(e&3)*5&31)>=2&&f++}let m=le(c,l);return{format:ne,version:1,createdAt:new Date().toISOString(),endianness:`little`,checksum:m,architecture:{hiddenDim:r.D,numNodeFeatures:r.F_in,numHops:r.numHops,weightTied:r.weightTied!==0,numLayers:r.numLayers,dirtySlots:i.dirtySlots|0,maxWeightOrd:i.maxWeightOrd|0,polMargin:i.polMargin|0,valWeight:i.valWeight|0,totalWeights:r.totalWeights,offsets:{offWIn:r.offWIn,offBIn:r.offBIn,offWMp:r.offWMp,mpStride:r.mpStride,offWPol:r.offWPol,offBPol:r.offBPol,offWPass:r.offWPass,offBPass:r.offBPass,offWValAvg:r.offWValAvg,offWValMax:r.offWValMax,offBVal:r.offBVal}},weightStats:{totalWeights:r.totalWeights,nonZeroWeights:u,sparsityPct:+((r.totalWeights-u)*100/Math.max(1,r.totalWeights)).toFixed(2),maxAbsWeight:d,avgActiveFibSlots:+(f/Math.max(1,u)).toFixed(2)},meta:e,weights:{wPackedEncoding:`base64-u32le`,wValEncoding:`base64-i32le`,wPackedBase64:L(c),wValBase64:oe(l)}}}loadCheckpoint(e,t,n={}){let r=ue(e),i=r.architecture,a={hiddenDim:i.hiddenDim,numNodeFeatures:i.numNodeFeatures,numHops:n.numHops??i.numHops,weightTied:i.weightTied,dirtySlots:i.dirtySlots,maxWeightOrd:i.maxWeightOrd,polMargin:i.polMargin,valWeight:i.valWeight,batchSize:n.batchSize??(t.numNodes>120?16:32),maxEvalChunk:n.maxEvalChunk??(t.numNodes>120?32:128),...n};if(this.setup(t,[],[],[],a),this._layout.totalWeights!==i.totalWeights)throw Error(`GoldenGraphWebGPU.loadCheckpoint: layout mismatch (${this._layout.totalWeights} vs ${i.totalWeights})`);return this.device.queue.writeBuffer(this._buffers.wPackedBuf,0,r.wPacked),this.device.queue.writeBuffer(this._buffers.wValBuf,0,r.wVal),this.device.queue.writeBuffer(this._buffers.remBuf,0,new Int32Array(i.totalWeights)),this}static async fromCheckpoint(t,n,r,i={}){let a=new e(t);return await a.initPipelines(),a.loadCheckpoint(n,r,i),a}releaseBuffers(){let e=this._buffers;if(e)for(let t of[`topoBuf`,`wPackedBuf`,`wValBuf`,`remBuf`,`actBuf`,`paramsRingBuf`,`dsTrainBuf`,`dsValBuf`,`dsTestBuf`,`inferDsBuf`,`readPolBuf`,`readValBuf`])e[t]?.destroy&&e[t].destroy();this._snapPacked&&=(this._snapPacked.destroy(),null),this._snapVal&&=(this._snapVal.destroy(),null),this._buffers={}}destroy(){this.releaseBuffers()}},ne=`numerak-golden-go-gnn-v1`,re=`ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/`,ie=(()=>{let e=new Int16Array(128).fill(-1);for(let t=0;t<64;t++)e[re.charCodeAt(t)]=t;return e})();function ae(e){let t=``,n=e.length;for(let r=0;r<n;r+=3){let i=e[r],a=r+1<n?e[r+1]:0,o=r+2<n?e[r+2]:0,s=i<<16|a<<8|o;t+=re[s>>>18&63],t+=re[s>>>12&63],t+=r+1<n?re[s>>>6&63]:`=`,t+=r+2<n?re[s&63]:`=`}return t}function I(e){let t=e.replace(/\s+/g,``),n=t.length;if(n&3)throw Error(`Invalid base64 checkpoint payload length`);let r=0;n>=2&&t[n-1]===`=`&&r++,n>=2&&t[n-2]===`=`&&r++;let i=new Uint8Array((n>>>2)*3-r),a=0;for(let e=0;e<n;e+=4){let n=ie[t.charCodeAt(e)],r=ie[t.charCodeAt(e+1)],o=t[e+2]===`=`?0:ie[t.charCodeAt(e+2)],s=t[e+3]===`=`?0:ie[t.charCodeAt(e+3)],c=n<<18|r<<12|o<<6|s;i[a++]=c>>>16&255,t[e+2]!==`=`&&(i[a++]=c>>>8&255),t[e+3]!==`=`&&(i[a++]=c&255)}return i}function L(e){let t=new Uint8Array(e.length*4),n=new DataView(t.buffer);for(let t=0;t<e.length;t++)n.setUint32(t*4,e[t],!0);return ae(t)}function oe(e){let t=new Uint8Array(e.length*4),n=new DataView(t.buffer);for(let t=0;t<e.length;t++)n.setInt32(t*4,e[t],!0);return ae(t)}function se(e){let t=I(e),n=new DataView(t.buffer,t.byteOffset,t.byteLength),r=new Uint32Array(t.byteLength>>>2);for(let e=0;e<r.length;e++)r[e]=n.getUint32(e*4,!0);return r}function ce(e){let t=I(e),n=new DataView(t.buffer,t.byteOffset,t.byteLength),r=new Int32Array(t.byteLength>>>2);for(let e=0;e<r.length;e++)r[e]=n.getInt32(e*4,!0);return r}function le(e,t){let n=2166136261;for(let t=0;t<e.length;t++)n=Math.imul(n^e[t],16777619)>>>0;for(let e=0;e<t.length;e++)n=Math.imul(n^t[e]>>>0,16777619)>>>0;return n.toString(16).padStart(8,`0`)}function ue(e){if(!e||e.format!==`numerak-golden-go-gnn-v1`)throw Error(`Unsupported Golden GNN checkpoint format: ${e?.format}`);let t=e.architecture,n=se(e.weights.wPackedBase64),r=ce(e.weights.wValBase64);if(r.length!==t.totalWeights||n.length!==t.totalWeights*4)throw Error(`Checkpoint weight array length mismatch`);if(e.checksum){let t=le(n,r);if(t!==e.checksum)throw Error(`Checkpoint checksum mismatch: expected ${e.checksum}, got ${t}`)}return{architecture:t,wPacked:n,wVal:r}}var de=class e{constructor(e,t,n={}){let r=ue(e);this.architecture=r.architecture,this.wVal=r.wVal,this.wPacked=r.wPacked,this.offsets=r.architecture.offsets,this.D=r.architecture.hiddenDim|0,this.F_in=r.architecture.numNodeFeatures|0,this.weightTied=!!r.architecture.weightTied,this.numHops=n.numHops??r.architecture.numHops,this.swapTopology(t,{numHops:this.numHops})}static fromCheckpoint(t,n,r={}){return new e(t,n,r)}swapTopology(e,{numHops:t=null}={}){this.N=e.numNodes|0,t!==null&&this.weightTied&&(this.numHops=Math.max(1,Math.min(8,t|0)));let n=this.N;this._e0=Array.from({length:n},()=>[]),this._e1=Array.from({length:n},()=>[]);for(let[t,n]of e.edgesType0)this._e0[t].push(n);for(let[t,n]of e.edgesType1)this._e1[t].push(n)}async inferBatch(e){let t=performance.now(),n=e.length,r=this.N,i=this.D,a=this.F_in,o=this.numHops,s=r+1,c=this.wVal,l=this.offsets,u=i*i,d=new Int32Array(n*s),f=new Int32Array(n),p=new Int32Array(r*i),m=new Int32Array(r*i),h=new Int32Array(i),g=new Int32Array(i),_=new Int32Array(i),v=new Int32Array(i),y=this._e0,b=this._e1;for(let t=0;t<n;t++){let n=e[t].featMasks;for(let e=0;e<r;e++){let t=n[e]>>>0,r=e*i;for(let e=0;e<i;e++){let n=c[l.offBIn+e],i=l.offWIn+e*a;for(let e=0;e<a;e++)t>>>e&1&&(n=n+c[i+e]|0);p[r+e]=n<0?0:n>512?512:n}}for(let e=0;e<o;e++){for(let e=0;e<i;e++){let t=0;for(let n=0;n<r;n++)t=t+p[n*i+e]|0;h[e]=Math.trunc(t/Math.max(1,r))|0}let t=this.weightTied?0:e,n=l.offWMp+t*l.mpStride;for(let e=0;e<r;e++){let t=e*i,r=y[e],a=b[e];for(let e=0;e<i;e++){let t=0;for(let n=0;n<r.length;n++)t=t+p[r[n]*i+e]|0;_[e]=t>>1;let n=0;for(let t=0;t<a.length;t++)n=n+p[a[t]*i+e]|0;v[e]=n>>1}for(let e=0;e<i;e++){let r=n+e*i,a=n+u+e*i,o=n+2*u+e*i,s=n+3*u+e*i,l=n+4*u+e,d=0;for(let e=0;e<i;e++)d=d+Math.imul(c[r+e],p[t+e])|0,d=d+Math.imul(c[a+e],_[e])|0,d=d+Math.imul(c[o+e],v[e])|0,d=d+Math.imul(c[s+e],h[e])|0;let f=(d>>8)+c[l]|0,g=f<-256?-256:f>256?256:f,y=p[t+e]+g|0;m[t+e]=y<0?0:y>512?512:y}}p.set(m)}for(let e=0;e<i;e++){let t=0,n=-1;for(let a=0;a<r;a++){let r=p[a*i+e];t=t+r|0,r>n&&(n=r)}h[e]=Math.trunc(t/Math.max(1,r))|0,g[e]=n<0?0:n}let x=t*s;for(let e=0;e<r;e++){let t=e*i,n=0;for(let e=0;e<i;e++)n=n+Math.imul(c[l.offWPol+e],p[t+e])|0;d[x+e]=(n>>7)+c[l.offBPol]|0}let S=0,C=0;for(let e=0;e<i;e++)S=S+Math.imul(c[l.offWPass+e],h[e])|0,C=C+Math.imul(c[l.offWValAvg+e],h[e])+Math.imul(c[l.offWValMax+e],g[e])|0;d[x+r]=(S>>7)+c[l.offBPass]|0,f[t]=(C>>7)+c[l.offBVal]|0}return{polLogitsFlat:d,valPreds:f,inferMs:performance.now()-t}}destroy(){}},fe=`numerak-golden-bidir-tf-v1`,pe={dModel:64,numHeads:4,ffnDim:128,numLayers:3,numNodeFeatures:32,enableDCA:!0,enableRelBias:!0,enableAuxHead:!0,dirtySlots:8,maxWeightOrd:11,actCap:512,attnTau:34,polMargin:233,valWeight:2,auxWeight:1,gradDivHeadOrd:15,gradDivAttnOrd:16,gradDivFfnOrd:15,gradDivInOrd:15,stepCapHead:3,stepCapBody:3,stepCapIn:3,batchSize:32,maxEvalChunk:64,seed:1597},me=64,he=256,ge=104*1024*1024;function _e(e=1597){let t=e>>>0||1;return()=>(t^=t<<13,t^=t>>>17,t^=t<<5,t>>>0)}function ve(e){let t=0,n=Math.max(1,e|0);for(;1<<t+1<=n;)t++;return t}function R(e,t){if(!e||t<2)return 0;let n=e>0?1:2;return(t&31|n<<20)>>>0}function ye(e,t,n,r,i){let a=e>>>20&3;if(a===0)return 0;let o=Math.max(2,Math.min(16,i|0)),s=0;for(let i=0;i<o;i++){let a=(i<4?e:i<8?t:i<12?n:r)>>>(i&3)*5&31;a>=2&&(s+=y[a])}return a===2?-s:s}function be(e,t){let n=e>>>0,r=t>>>0;return n=Math.imul(n^r&255,16777619)>>>0,n=Math.imul(n^r>>>8&255,16777619)>>>0,n=Math.imul(n^r>>>16&255,16777619)>>>0,n=Math.imul(n^r>>>24&255,16777619)>>>0,n}function xe(e,t){let n=2166136261;for(let t=0;t<e.length;t++)n=be(n,e[t]);for(let e=0;e<t.length;e++)n=be(n,t[e]>>>0);return n.toString(16).padStart(8,`0`)}function Se(e){if(typeof Buffer<`u`)return Buffer.from(e.buffer,e.byteOffset,e.byteLength).toString(`base64`);let t=``,n=32768;for(let r=0;r<e.length;r+=n)t+=String.fromCharCode(...e.subarray(r,r+n));return btoa(t)}function Ce(e){if(typeof Buffer<`u`){let t=Buffer.from(e,`base64`);return new Uint8Array(t.buffer,t.byteOffset,t.byteLength)}let t=atob(e),n=new Uint8Array(t.length);for(let e=0;e<t.length;e++)n[e]=t.charCodeAt(e);return n}function we(e,t){return t===0?0:Math.trunc(e/t)}function Te(e,t){if(e<=0)return 256;let n=Math.max(1,t|0),r=Math.trunc(e/n);if(r>=13)return 0;let i=e-r*n,a=Ee[r],o=Ee[r+1];return Math.max(0,a-Math.trunc((a-o)*i/n))}var Ee=[256,158,98,60,37,23,14,9,5,3,2,1,1,0,0,0];function De(e){let t=e|0,n=t*t,r=new Uint32Array(n*n);for(let e=0;e<n;e++){let i=e/t|0,a=e%t,o=e*n;for(let e=0;e<n;e++){let n=e/t|0,s=e%t,c=Math.abs(i-n),l=Math.abs(a-s),u=c+l,d=Math.max(c,l),f=Math.min(c,l),p=15;p=u===0?0:u===1?1:d===1&&f===1?2:u===2?3:d===2&&f===1?4:d===2&&f===2?5:u===3&&f===0?6:d===3&&f===1?7:d===3?8:d===4?9:d===5?10:d<=7?11:d<=10?12:d<=13?13:d<=16?14:15,r[o+e]=p}}return r}function Oe(e){let t=e.numNodes|0;if(e.relIdx&&e.relIdx.length>=t*t)return e.relIdx instanceof Uint32Array?e.relIdx.subarray(0,t*t):Uint32Array.from(e.relIdx.slice(0,t*t));let n=e.gridSize||Math.round(Math.sqrt(t));if(n*n===t&&(e.gridSize||!e.edgesType0&&!e.edgesType1))return De(n);let r=new Uint32Array(t*t);r.fill(15);let i=e.edgesType0||[],a=e.edgesType1||[],o=Array.from({length:t},()=>[]);for(let e=0;e<t;e++){r[e*t+e]=0;let n=i[e];if(n)for(let i=0;i<n.length;i++){let a=n[i]|0;a>=0&&a<t&&(r[e*t+a]=1,o[e].push(a))}let s=a[e];if(s)for(let n=0;n<s.length;n++){let i=s[n]|0;i>=0&&i<t&&r[e*t+i]>2&&(r[e*t+i]=2)}}let s=new Int32Array(t),c=new Int32Array(t);for(let e=0;e<t;e++){s.fill(-1),s[e]=0;let n=0,i=0;c[i++]=e;let a=e*t;for(;n<i;){let e=c[n++],t=s[e]+1,l=o[e];for(let e=0;e<l.length;e++){let n=l[e];s[n]<0&&(s[n]=t,c[i++]=n,r[a+n]===15&&(r[a+n]=Math.min(14,t+1)))}}}return r}function ke(e,t){let n=e.legalWords;if(n&&n.length>0){let e=t>>>5;return e>=n.length?!1:(n[e]>>>(t&31)&1)!=0}let r=e.legalMask??0;return t<32?(r>>>t&1)!=0:!1}function Ae(e,t){let n=t|0,r=n+3>>2,i=24+n+r,a=e.length,o=new Uint32Array(Math.max(1,a*i));for(let t=0;t<a;t++){let a=e[t],s=t*i;if(a.legalWords&&a.legalWords.length>0){let e=Math.min(12,a.legalWords.length);for(let t=0;t<e;t++)o[s+t]=a.legalWords[t]>>>0}else o[s]=(a.legalMask??0)>>>0;let c=+(a.bestMove!==void 0&&a.bestMove!==null&&a.bestMove>=0&&a.bestMove<=n);o[s+12]=c?a.bestMove>>>0:4294967295;let l=a.valTarget===void 0?Math.max(-512,Math.min(512,Math.trunc((a.valTargetScoreHalfPts===void 0?a.scoreHalfPts??0:a.valTargetScoreHalfPts)*8))):Math.max(-512,Math.min(512,a.valTarget|0));o[s+13]=l>>>0;let u=Array.isArray(a.softMoves)&&a.softMoves.length>0&&Array.isArray(a.softWeights),d=0;if(u){d=Math.min(4,a.softMoves.length,a.softWeights.length);let e=0;for(let t=0;t<d;t++)e+=Math.max(0,a.softWeights[t]|0);let t=Math.max(1,e),n=0;for(let e=0;e<d;e++){o[s+16+e]=(a.softMoves[e]|0)>>>0;let r=e===d-1?Math.max(1,256-n):Math.max(1,Math.trunc(Math.max(0,a.softWeights[e]|0)*256/t));o[s+20+e]=r>>>0,n+=r}}else c&&(d=1,o[s+16]=a.bestMove>>>0,o[s+20]=256);let f=a.auxTargets&&a.auxTargets.length>=n?1:0;o[s+14]=(!!c|(u?2:0)|(f?4:0)|d<<8)>>>0;let p=a.scoreHalfPts??a.valTarget??0,m=p>0?1:p<0?-1:0;o[s+15]=m>>>0;let h=a.featMasks||a.nodeFeats;for(let e=0;e<n;e++)o[s+24+e]=(h?h[e]??0:0)>>>0;if(f){let e=a.auxTargets,t=s+24+n;for(let i=0;i<r;i++){let r=i*4,a=r<n?Math.max(-127,Math.min(127,e[r]|0))&255:0,s=r+1<n?Math.max(-127,Math.min(127,e[r+1]|0))&255:0,c=r+2<n?Math.max(-127,Math.min(127,e[r+2]|0))&255:0,l=r+3<n?Math.max(-127,Math.min(127,e[r+3]|0))&255:0;o[t+i]=(a|s<<8|c<<16|l<<24)>>>0}}}return{data:o,wordsPerSample:i,count:a}}var je=`
${x}

struct BidirParams {
    num_nodes: u32,
    num_feats: u32,
    d_model: u32,
    num_heads: u32,

    head_dim: u32,
    ffn_dim: u32,
    num_layers: u32,
    cur_layer: u32,

    batch_size: u32,
    batch_offset: u32,
    total_samples: u32,
    words_per_sample: u32,

    eval_mode: u32,
    enable_dca: u32,
    enable_rel_bias: u32,
    enable_aux_head: u32,

    dirty_slots: u32,
    max_weight_ord: i32,
    act_cap: i32,
    attn_tau: i32,

    pol_margin: i32,
    val_weight: i32,
    aux_weight: i32,
    proj_shift: u32,

    qk_shift: u32,
    ff2_shift: u32,
    div_head: i32,
    div_attn: i32,

    div_ffn: i32,
    div_in: i32,
    cap_head: i32,
    cap_body: i32,

    cap_in: i32,
    epoch_seed: u32,
    coprime_step: u32,
    total_w_cells: u32,

    off_w_emb: u32,
    off_b_emb: u32,
    off_layers_w: u32,
    layer_w_stride: u32,

    off_heads_w: u32,
    off_h_all: u32,
    off_layer_act: u32,
    layer_act_stride: u32,

    off_g_h_all: u32,
    off_bwd_scratch: u32,
    off_pool: u32,
    off_pol_out: u32,

    off_val_out: u32,
    off_aux_out: u32,
    off_g_pol: u32,
    off_g_val: u32,

    off_g_aux: u32,
    max_b: u32,
    pad0: u32,
    pad1: u32,

    pad2: u32,
    pad3: u32,
    pad4: u32,
    pad5: u32,

    pad6: u32,
    pad7: u32,
    pad8: u32,
    pad9: u32,
};

@group(0) @binding(0) var<uniform> P: BidirParams;
@group(0) @binding(1) var<storage, read> ds_buf: array<u32>;
@group(0) @binding(2) var<storage, read> rel_buf: array<u32>;
@group(0) @binding(3) var<storage, read_write> w_packed: array<vec4<u32>>;
@group(0) @binding(4) var<storage, read_write> w_val: array<i32>;
@group(0) @binding(5) var<storage, read_write> rem_buf: array<i32>;
@group(0) @binding(6) var<storage, read_write> act_buf: array<i32>;
@group(0) @binding(7) var<storage, read_write> grad_w: array<atomic<i32>>;

var<private> FIB_TBL: array<i32, 35> = array<i32, 35>(
    0, 1, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233, 377, 610, 987, 1597,
    2584, 4181, 6765, 10946, 17711, 28657, 46368, 75025, 121393, 196418,
    317811, 514229, 832040, 1346269, 2178309, 3524578, 5702887
);

var<private> PHI_POW_INV256: array<i32, 16> = array<i32, 16>(
    256, 158, 98, 60, 37, 23, 14, 9, 5, 3, 2, 1, 1, 0, 0, 0
);

fn fib_at(k: i32) -> i32 {
    return FIB_TBL[u32(clamp(k, 0, 34))];
}

fn fib_ord_floor(abs_v: i32) -> i32 {
    if (abs_v <= 0) { return 0; }
    var lo: i32 = 2;
    var hi: i32 = 30;
    loop {
        if (lo >= hi) { break; }
        let mid = (lo + hi + 1) >> 1u;
        if (FIB_TBL[u32(mid)] <= abs_v) { lo = mid; } else { hi = mid - 1; }
    }
    return lo;
}

fn golden_exp_phi256(delta: i32, tau: i32) -> i32 {
    if (delta <= 0) { return 256; }
    let t = max(1, tau);
    let qr = mwn_golden_divrem_i32(delta, t);
    let q = qr.x;
    if (q >= 13) { return 0; }
    let r = qr.y;
    let hi = PHI_POW_INV256[u32(q)];
    let lo = PHI_POW_INV256[u32(q + 1)];
    return max(0, hi - mwn_golden_div_i32((hi - lo) * r, t));
}

fn sample_idx(s: u32) -> u32 {
    if (P.eval_mode != 0u) {
        return min(P.total_samples - 1u, P.batch_offset + s);
    }
    let idx = P.batch_offset + s;
    return (P.epoch_seed + idx * P.coprime_step) % max(1u, P.total_samples);
}

fn is_legal_action(sb: u32, m: u32) -> bool {
    let w_idx = m >> 5u;
    if (w_idx >= 12u) { return false; }
    return ((ds_buf[sb + w_idx] >> (m & 31u)) & 1u) != 0u;
}

fn read_aux_target_i32(sb: u32, n: u32) -> i32 {
    let w = ds_buf[sb + 24u + P.num_nodes + (n >> 2u)];
    let b = (w >> ((n & 3u) * 8u)) & 0xFFu;
    return select(i32(b), i32(b) - 256, b >= 128u);
}

// Dirty-Dorf weight cell helpers
fn get_slot(c: vec4<u32>, j: u32) -> u32 {
    let w = select(select(select(c.x, c.y, j >= 4u), c.z, j >= 8u), c.w, j >= 12u);
    return (w >> ((j & 3u) * 5u)) & 31u;
}

fn set_slot(c: ptr<function, vec4<u32>>, j: u32, val: u32) {
    let sh = (j & 3u) * 5u;
    let mask = ~(31u << sh);
    let v = (val & 31u) << sh;
    let wi = j >> 2u;
    if (wi == 0u) { (*c).x = ((*c).x & mask) | v; }
    else if (wi == 1u) { (*c).y = ((*c).y & mask) | v; }
    else if (wi == 2u) { (*c).z = ((*c).z & mask) | v; }
    else { (*c).w = ((*c).w & mask) | v; }
}

fn finalize_dirty_cell(c_in: vec4<u32>, sign_val: i32, slots: u32) -> vec4<u32> {
    if (sign_val == 0) { return vec4<u32>(0u); }
    var any_nz = false;
    for (var j: u32 = 0u; j < slots; j++) {
        if (get_slot(c_in, j) >= 2u) { any_nz = true; break; }
    }
    if (!any_nz) { return vec4<u32>(0u); }
    var c = c_in;
    let sc: u32 = select(2u, 1u, sign_val > 0);
    c.x = (c.x & 0x000FFFFFu) | (sc << 20u);
    return c;
}

fn eval_dirty_cell(c: vec4<u32>, max_slots: u32) -> i32 {
    let sc = (c.x >> 20u) & 3u;
    if (sc == 0u) { return 0; }
    let slots = clamp(max_slots, 2u, 16u);
    var mag: i32 = 0;
    for (var j: u32 = 0u; j < slots; j++) {
        let o = get_slot(c, j);
        if (o >= 2u) { mag += FIB_TBL[o]; }
    }
    return select(mag, -mag, sc == 2u);
}

fn pack_dirty_magnitude(sign_val: i32, mag_in: i32, max_ord: i32, max_slots: u32) -> vec4<u32> {
    let m_ord = clamp(max_ord, 6, 28);
    var rem = min(mag_in, FIB_TBL[u32(m_ord)]);
    if (rem <= 0 || sign_val == 0) { return vec4<u32>(0u); }
    var c = vec4<u32>(0u);
    let slots = clamp(max_slots, 2u, 16u);
    var slot: u32 = 0u;
    for (var k: i32 = m_ord; k >= 2; k--) {
        if (slot >= slots) { break; }
        let fv = FIB_TBL[u32(k)];
        if (fv <= rem) {
            set_slot(&c, slot, u32(k));
            rem -= fv;
            slot++;
        }
    }
    return finalize_dirty_cell(c, sign_val, slots);
}

fn reshape_dirty_cell(cell_in: vec4<u32>, dir: i32, step_ord_in: i32, max_ord: i32, max_slots: u32) -> vec4<u32> {
    let slots = clamp(max_slots, 2u, 16u);
    let m_ord = clamp(max_ord, 6, 28);
    let step_ord = clamp(step_ord_in, 2, m_ord);
    if (dir == 0) { return cell_in; }
    var c = cell_in;
    let sc = (c.x >> 20u) & 3u;
    let cur_sign: i32 = select(select(0, -1, sc == 2u), 1, sc == 1u);

    if (cur_sign == 0) {
        set_slot(&c, 0u, u32(step_ord));
        return finalize_dirty_cell(c, dir, slots);
    }

    if (cur_sign == dir) {
        for (var j: u32 = 0u; j < slots; j++) {
            if (get_slot(c, j) == 0u) {
                set_slot(&c, j, u32(step_ord));
                return finalize_dirty_cell(c, cur_sign, slots);
            }
        }
        var best_i: u32 = 0u;
        var best_j: u32 = 1u;
        var found_pair = false;
        var min_sum: u32 = 999u;
        for (var i: u32 = 0u; i < slots; i++) {
            let oi = get_slot(c, i);
            for (var j: u32 = i + 1u; j < slots; j++) {
                let oj = get_slot(c, j);
                if ((oi + 1u == oj || oj + 1u == oi) && max(oi, oj) < u32(m_ord)) {
                    let s_ij = oi + oj;
                    if (s_ij < min_sum) {
                        min_sum = s_ij;
                        best_i = i;
                        best_j = j;
                        found_pair = true;
                    }
                }
            }
        }
        if (found_pair) {
            let hi = max(get_slot(c, best_i), get_slot(c, best_j));
            set_slot(&c, best_i, hi + 1u);
            set_slot(&c, best_j, u32(step_ord));
            return finalize_dirty_cell(c, cur_sign, slots);
        }
        var min_idx: u32 = 0u;
        var min_ord: u32 = 999u;
        for (var j: u32 = 0u; j < slots; j++) {
            let o = get_slot(c, j);
            if (o < min_ord) { min_ord = o; min_idx = j; }
        }
        if (min_ord < u32(m_ord)) {
            set_slot(&c, min_idx, min(u32(m_ord), max(min_ord + 1u, u32(step_ord))));
        }
        return finalize_dirty_cell(c, cur_sign, slots);
    }

    let step_val = fib_at(step_ord);
    var best_idx: u32 = 999u;
    var best_ord: u32 = 999u;
    for (var j: u32 = 0u; j < slots; j++) {
        let o = get_slot(c, j);
        if (o >= u32(step_ord) && o < best_ord) {
            best_ord = o;
            best_idx = j;
        }
    }
    if (best_idx < slots) {
        if (best_ord == u32(step_ord)) {
            set_slot(&c, best_idx, 0u);
            return finalize_dirty_cell(c, cur_sign, slots);
        }
        if (best_ord == u32(step_ord) + 1u) {
            set_slot(&c, best_idx, select(0u, best_ord - 2u, best_ord >= 4u));
            return finalize_dirty_cell(c, cur_sign, slots);
        }
        var empty_j: u32 = 999u;
        for (var j: u32 = 0u; j < slots; j++) {
            if (get_slot(c, j) == 0u) { empty_j = j; break; }
        }
        if (empty_j < slots && best_ord >= 4u) {
            set_slot(&c, best_idx, best_ord - 1u);
            set_slot(&c, empty_j, best_ord - 2u);
            return finalize_dirty_cell(c, cur_sign, slots);
        }
        set_slot(&c, best_idx, best_ord - 1u);
        return finalize_dirty_cell(c, cur_sign, slots);
    }
    let cur_mag = abs(eval_dirty_cell(c, slots));
    let next_val = cur_sign * cur_mag + dir * step_val;
    if (next_val == 0) { return vec4<u32>(0u); }
    let next_sign = select(-1, 1, next_val > 0);
    return pack_dirty_magnitude(next_sign, abs(next_val), m_ord, slots);
}

// Weight offsets per layer l
fn lw_base(l: u32) -> u32 { return P.off_layers_w + l * P.layer_w_stride; }
fn off_wq(l: u32) -> u32 { return lw_base(l); }
fn off_bq(l: u32) -> u32 { return off_wq(l) + P.d_model * P.d_model; }
fn off_wk(l: u32) -> u32 { return off_bq(l) + P.d_model; }
fn off_bk(l: u32) -> u32 { return off_wk(l) + P.d_model * P.d_model; }
fn off_wv(l: u32) -> u32 { return off_bk(l) + P.d_model; }
fn off_bv(l: u32) -> u32 { return off_wv(l) + P.d_model * P.d_model; }
fn off_wo(l: u32) -> u32 { return off_bv(l) + P.d_model; }
fn off_bo(l: u32) -> u32 { return off_wo(l) + P.d_model * P.d_model; }
fn off_brel(l: u32) -> u32 { return off_bo(l) + P.d_model; }
fn off_bgrn(l: u32) -> u32 { return off_brel(l) + P.num_heads * 16u; }
fn off_wgrn(l: u32) -> u32 { return off_bgrn(l) + 4u * 6u * P.d_model; }
fn off_wff1(l: u32) -> u32 { return off_wgrn(l) + 4u * P.d_model; }
fn off_bff1(l: u32) -> u32 { return off_wff1(l) + P.ffn_dim * P.d_model; }
fn off_wff2(l: u32) -> u32 { return off_bff1(l) + P.ffn_dim; }
fn off_bff2(l: u32) -> u32 { return off_wff2(l) + P.d_model * P.ffn_dim; }

// Readout head weight offsets
fn off_bgrn_out() -> u32 { return P.off_heads_w; }
fn off_wgrn_out() -> u32 { return off_bgrn_out() + 7u * P.d_model; }
fn off_w_pol() -> u32 { return off_wgrn_out() + P.d_model; }
fn off_b_pol() -> u32 { return off_w_pol() + P.d_model; }
fn off_w_pass() -> u32 { return off_b_pol() + 1u; }
fn off_b_pass() -> u32 { return off_w_pass() + P.d_model; }
fn off_w_val_avg() -> u32 { return off_b_pass() + 1u; }
fn off_w_val_max() -> u32 { return off_w_val_avg() + P.d_model; }
fn off_b_val() -> u32 { return off_w_val_max() + P.d_model; }
fn off_w_aux() -> u32 { return off_b_val() + 1u; }
fn off_b_aux() -> u32 { return off_w_aux() + P.d_model; }

// Activation offsets (strictly O(B * L * N * D), ZERO O(N^2) storage)
fn off_h_layer(l: u32) -> u32 { return P.off_h_all + l * P.max_b * P.num_nodes * P.d_model; }
fn off_h_final() -> u32 { return off_h_layer(P.num_layers + 1u); }

fn la_base(l: u32) -> u32 { return P.off_layer_act + l * P.layer_act_stride; }
fn off_xq(l: u32) -> u32 { return la_base(l); }
fn off_xk(l: u32) -> u32 { return off_xq(l) + P.max_b * P.num_nodes * P.d_model; }
fn off_xv(l: u32) -> u32 { return off_xk(l) + P.max_b * P.num_nodes * P.d_model; }
fn off_xf(l: u32) -> u32 { return off_xv(l) + P.max_b * P.num_nodes * P.d_model; }
fn off_q(l: u32) -> u32 { return off_xf(l) + P.max_b * P.num_nodes * P.d_model; }
fn off_k(l: u32) -> u32 { return off_q(l) + P.max_b * P.num_nodes * P.d_model; }
fn off_v(l: u32) -> u32 { return off_k(l) + P.max_b * P.num_nodes * P.d_model; }
fn off_m_ctx(l: u32) -> u32 { return off_v(l) + P.max_b * P.num_nodes * P.d_model; }
fn off_u_mid(l: u32) -> u32 { return off_m_ctx(l) + P.max_b * P.num_nodes * P.d_model; }
fn off_ff1(l: u32) -> u32 { return off_u_mid(l) + P.max_b * P.num_nodes * P.d_model; }
fn off_attn_stat(l: u32) -> u32 { return off_ff1(l) + P.max_b * P.num_nodes * P.ffn_dim; }
fn off_norm_qkv(l: u32) -> u32 { return off_attn_stat(l) + P.max_b * P.num_heads * P.num_nodes * 3u; }

// Backward gradient scratch offsets (reused per layer)
fn off_gh_layer(l: u32) -> u32 { return P.off_g_h_all + l * P.max_b * P.num_nodes * P.d_model; }
fn off_g_final() -> u32 { return off_gh_layer(P.num_layers + 1u); }
fn off_g_ff1() -> u32 { return P.off_bwd_scratch; }
fn off_g_xf() -> u32 { return off_g_ff1() + P.max_b * P.num_nodes * P.ffn_dim; }
fn off_g_u() -> u32 { return off_g_xf() + P.max_b * P.num_nodes * P.d_model; }
fn off_g_m() -> u32 { return off_g_u() + P.max_b * P.num_nodes * P.d_model; }
fn off_g_q() -> u32 { return off_g_m() + P.max_b * P.num_nodes * P.d_model; }
fn off_g_k() -> u32 { return off_g_q() + P.max_b * P.num_nodes * P.d_model; }
fn off_g_v() -> u32 { return off_g_k() + P.max_b * P.num_nodes * P.d_model; }
fn off_g_xq() -> u32 { return off_g_v() + P.max_b * P.num_nodes * P.d_model; }
fn off_g_xk() -> u32 { return off_g_xq() + P.max_b * P.num_nodes * P.d_model; }
fn off_g_xv() -> u32 { return off_g_xk() + P.max_b * P.num_nodes * P.d_model; }

fn off_pool_avg() -> u32 { return P.off_pool; }
fn off_pool_max() -> u32 { return P.off_pool + P.max_b * P.d_model; }
fn off_pool_max_idx() -> u32 { return P.off_pool + 2u * P.max_b * P.d_model; }
`,Me=`
${je}

var<workgroup> wg_i32: array<i32, 64>;
var<workgroup> wg_q: array<i32, 32>;
var<workgroup> wg_mix: array<i32, 2048>;

@compute @workgroup_size(64)
fn emb_fwd(@builtin(global_invocation_id) gid: vec3<u32>) {
    let idx = gid.x;
    let total = P.batch_size * P.num_nodes * P.d_model;
    if (idx >= total) { return; }
    let D = P.d_model;
    let d = idx % D;
    let sn = idx / D;
    let n = sn % P.num_nodes;
    let s = sn / P.num_nodes;
    let sb = sample_idx(s) * P.words_per_sample;
    let feat_mask = ds_buf[sb + 24u + n];

    var acc: i32 = w_val[P.off_b_emb + d];
    let F = P.num_feats;
    for (var f: u32 = 0u; f < F; f++) {
        if (((feat_mask >> f) & 1u) != 0u) {
            acc += w_val[P.off_w_emb + f * D + d];
        }
    }
    act_buf[off_h_layer(0u) + idx] = clamp(acc, -P.act_cap, P.act_cap);
}

@compute @workgroup_size(64)
fn grn_qkv_fwd(@builtin(global_invocation_id) gid: vec3<u32>) {
    let sn = gid.x;
    if (sn >= P.batch_size * P.num_nodes) { return; }
    let l = P.cur_layer;
    let D = P.d_model;
    let xq_b = off_xq(l) + sn * D;
    let xk_b = off_xk(l) + sn * D;
    let xv_b = off_xv(l) + sn * D;

    if (P.enable_dca == 0u) {
        let hin_b = off_h_layer(l) + sn * D;
        for (var d: u32 = 0u; d < D; d++) {
            let v = act_buf[hin_b + d];
            act_buf[xq_b + d] = v;
            act_buf[xk_b + d] = v;
            act_buf[xv_b + d] = v;
        }
        return;
    }

    let bgrn_b = off_bgrn(l);
    let wgrn_b = off_wgrn(l);
    let gate_sh = P.proj_shift + 3u;
    var wbar_q: array<i32, 6>;
    var wbar_k: array<i32, 6>;
    var wbar_v: array<i32, 6>;
    for (var m: u32 = 0u; m <= l; m++) {
        let gm_b = off_h_layer(m) + sn * D;
        var gq: i32 = 0;
        var gk: i32 = 0;
        var gv: i32 = 0;
        for (var d: u32 = 0u; d < D; d++) {
            let gd = act_buf[gm_b + d];
            if (gd != 0) {
                gq += w_val[wgrn_b + 0u * D + d] * gd;
                gk += w_val[wgrn_b + 1u * D + d] * gd;
                gv += w_val[wgrn_b + 2u * D + d] * gd;
            }
        }
        wbar_q[m] = clamp(gq >> gate_sh, 0, 64);
        wbar_k[m] = clamp(gk >> gate_sh, 0, 64);
        wbar_v[m] = clamp(gv >> gate_sh, 0, 64);
    }

    for (var d: u32 = 0u; d < D; d++) {
        var aq: i32 = 0;
        var ak: i32 = 0;
        var av: i32 = 0;
        for (var m: u32 = 0u; m <= l; m++) {
            let xm = act_buf[off_h_layer(m) + sn * D + d];
            if (xm != 0) {
                let wqm = w_val[bgrn_b + (0u * 6u + m) * D + d] + wbar_q[m];
                let wkm = w_val[bgrn_b + (1u * 6u + m) * D + d] + wbar_k[m];
                let wvm = w_val[bgrn_b + (2u * 6u + m) * D + d] + wbar_v[m];
                aq += wqm * xm;
                ak += wkm * xm;
                av += wvm * xm;
            }
        }
        act_buf[xq_b + d] = clamp(aq >> 6u, -P.act_cap, P.act_cap);
        act_buf[xk_b + d] = clamp(ak >> 6u, -P.act_cap, P.act_cap);
        act_buf[xv_b + d] = clamp(av >> 6u, -P.act_cap, P.act_cap);
    }
}

@compute @workgroup_size(64)
fn qkv_fwd(@builtin(global_invocation_id) gid: vec3<u32>) {
    let idx = gid.x;
    let total = P.batch_size * P.num_nodes * P.d_model;
    if (idx >= total) { return; }
    let l = P.cur_layer;
    let D = P.d_model;
    let d = idx % D;
    let sn = idx / D;

    let xq_off = off_xq(l) + sn * D;
    let xk_off = off_xk(l) + sn * D;
    let xv_off = off_xv(l) + sn * D;

    var sum_q: i32 = 0;
    var sum_k: i32 = 0;
    var sum_v: i32 = 0;
    for (var i: u32 = 0u; i < D; i++) {
        sum_q += abs(act_buf[xq_off + i]);
        sum_k += abs(act_buf[xk_off + i]);
        sum_v += abs(act_buf[xv_off + i]);
    }
    let mean_q = max(16, sum_q >> P.proj_shift);
    let mean_k = max(16, sum_k >> P.proj_shift);
    let mean_v = max(16, sum_v >> P.proj_shift);

    if (d == 0u) {
        let nb = off_norm_qkv(l) + sn * 3u;
        act_buf[nb + 0u] = mean_q;
        act_buf[nb + 1u] = mean_k;
        act_buf[nb + 2u] = mean_v;
    }

    let wq_row = off_wq(l) + d * D;
    let wk_row = off_wk(l) + d * D;
    let wv_row = off_wv(l) + d * D;
    var acc_q: i32 = 0;
    var acc_k: i32 = 0;
    var acc_v: i32 = 0;
    for (var i: u32 = 0u; i < D; i++) {
        let xqi = act_buf[xq_off + i];
        let xki = act_buf[xk_off + i];
        let xvi = act_buf[xv_off + i];
        if (xqi != 0) { acc_q += w_val[wq_row + i] * xqi; }
        if (xki != 0) { acc_k += w_val[wk_row + i] * xki; }
        if (xvi != 0) { acc_v += w_val[wv_row + i] * xvi; }
    }
    let sh_n = select(2u, P.proj_shift - 4u, P.proj_shift > 6u);
    let q_n = mwn_golden_div_i32(acc_q >> sh_n, mean_q);
    let k_n = mwn_golden_div_i32(acc_k >> sh_n, mean_k);
    let v_n = mwn_golden_div_i32(acc_v >> sh_n, mean_v);
    let qkv_cap = min(256, P.act_cap);
    act_buf[off_q(l) + idx] = clamp(q_n + w_val[off_bq(l) + d], -qkv_cap, qkv_cap);
    act_buf[off_k(l) + idx] = clamp(k_n + w_val[off_bk(l) + d], -qkv_cap, qkv_cap);
    act_buf[off_v(l) + idx] = clamp(v_n + w_val[off_bv(l) + d], -qkv_cap, qkv_cap);
}

// Pure-Integer Flash Bidirectional Golden Attention (Zero O(N^2) VRAM, arbitrary N <= 512+)
// Dispatch: (N, B * H, 1) with @workgroup_size(64)
@compute @workgroup_size(64)
fn attn_flash_fwd(
    @builtin(workgroup_id) wid: vec3<u32>,
    @builtin(local_invocation_id) lid: vec3<u32>
) {
    let t = wid.x;
    let sh = wid.y;
    let tid = lid.x;
    let N = P.num_nodes;
    let H = P.num_heads;
    let Dh = P.head_dim;
    let D = P.d_model;
    if (t >= N || sh >= P.batch_size * H) { return; }

    let s = sh / H;
    let h = sh % H;
    let l = P.cur_layer;
    let q_base = off_q(l) + (s * N + t) * D + h * Dh;
    let k_s_base = off_k(l) + s * N * D + h * Dh;
    let v_s_base = off_v(l) + s * N * D + h * Dh;
    let brel_base = off_brel(l) + h * 16u;
    let rel_row = t * N;

    if (tid < Dh) {
        wg_q[tid] = act_buf[q_base + tid];
    }
    workgroupBarrier();

    // Pass 1: parallel max score across all u in 0..N-1
    var loc_max: i32 = -2147483647;
    for (var u: u32 = tid; u < N; u += 64u) {
        let ku = k_s_base + u * D;
        var dot: i32 = 0;
        for (var c: u32 = 0u; c < Dh; c++) {
            dot += wg_q[c] * act_buf[ku + c];
        }
        var rb: i32 = 0;
        if (P.enable_rel_bias != 0u) {
            rb = w_val[brel_base + (rel_buf[rel_row + u] & 15u)] * 4;
        }
        let sc = (dot >> P.qk_shift) + rb;
        if (sc > loc_max) { loc_max = sc; }
    }
    wg_i32[tid] = loc_max;
    workgroupBarrier();

    for (var stride: u32 = 32u; stride > 0u; stride >>= 1u) {
        if (tid < stride) {
            wg_i32[tid] = max(wg_i32[tid], wg_i32[tid + stride]);
        }
        workgroupBarrier();
    }
    let s_max = wg_i32[0];
    workgroupBarrier();

    // Pass 2: parallel golden_exp sum + weighted value accumulation
    var loc_wsum: i32 = 0;
    let mix_row = tid * 32u;
    for (var c: u32 = 0u; c < Dh; c++) {
        wg_mix[mix_row + c] = 0;
    }
    for (var u: u32 = tid; u < N; u += 64u) {
        let ku = k_s_base + u * D;
        var dot: i32 = 0;
        for (var c: u32 = 0u; c < Dh; c++) {
            dot += wg_q[c] * act_buf[ku + c];
        }
        var rb: i32 = 0;
        if (P.enable_rel_bias != 0u) {
            rb = w_val[brel_base + (rel_buf[rel_row + u] & 15u)] * 4;
        }
        let sc = (dot >> P.qk_shift) + rb;
        let wu = golden_exp_phi256(s_max - sc, P.attn_tau);
        if (wu > 0) {
            loc_wsum += wu;
            let vu = v_s_base + u * D;
            for (var c: u32 = 0u; c < Dh; c++) {
                wg_mix[mix_row + c] += wu * act_buf[vu + c];
            }
        }
    }
    wg_i32[tid] = loc_wsum;
    workgroupBarrier();

    for (var stride: u32 = 32u; stride > 0u; stride >>= 1u) {
        if (tid < stride) {
            wg_i32[tid] += wg_i32[tid + stride];
            let r_a = tid * 32u;
            let r_b = (tid + stride) * 32u;
            for (var c: u32 = 0u; c < Dh; c++) {
                wg_mix[r_a + c] += wg_mix[r_b + c];
            }
        }
        workgroupBarrier();
    }

    let w_sum = max(1, wg_i32[0]);
    if (tid == 0u) {
        let stat_b = off_attn_stat(l) + ((s * H + h) * N + t) * 3u;
        act_buf[stat_b + 0u] = s_max;
        act_buf[stat_b + 1u] = w_sum;
        act_buf[stat_b + 2u] = 0;
    }
    if (tid < Dh) {
        let m_off = off_m_ctx(l) + (s * N + t) * D + h * Dh + tid;
        act_buf[m_off] = clamp(mwn_golden_div_i32(wg_mix[tid], w_sum), -P.act_cap, P.act_cap);
    }
}

@compute @workgroup_size(64)
fn wo_res_fwd(@builtin(global_invocation_id) gid: vec3<u32>) {
    let idx = gid.x;
    let total = P.batch_size * P.num_nodes * P.d_model;
    if (idx >= total) { return; }
    let l = P.cur_layer;
    let D = P.d_model;
    let d = idx % D;
    let sn = idx / D;

    let m_base = off_m_ctx(l) + sn * D;
    let wo_row = off_wo(l) + d * D;
    var acc: i32 = 0;
    for (var i: u32 = 0u; i < D; i++) {
        let mv = act_buf[m_base + i];
        if (mv != 0) { acc += w_val[wo_row + i] * mv; }
    }
    let delta = (acc >> (P.proj_shift + 2u)) + w_val[off_bo(l) + d];
    let u_val = act_buf[off_h_layer(l) + idx] + delta;
    act_buf[off_u_mid(l) + idx] = clamp(u_val, -P.act_cap, P.act_cap);
}

@compute @workgroup_size(64)
fn grn_ffn_fwd(@builtin(global_invocation_id) gid: vec3<u32>) {
    let sn = gid.x;
    if (sn >= P.batch_size * P.num_nodes) { return; }
    let l = P.cur_layer;
    let D = P.d_model;
    let xf_b = off_xf(l) + sn * D;

    var sum_v: i32 = 0;
    if (P.enable_dca == 0u) {
        let u_b = off_u_mid(l) + sn * D;
        for (var d: u32 = 0u; d < D; d++) {
            let v = act_buf[u_b + d];
            act_buf[xf_b + d] = v;
            sum_v += v;
        }
    } else {
        let bgrn_f = off_bgrn(l) + 3u * 6u * D;
        let wgrn_f = off_wgrn(l) + 3u * D;
        let gate_sh = P.proj_shift + 3u;
        var wbar_f: array<i32, 6>;
        for (var m: u32 = 0u; m <= l; m++) {
            let gm_b = off_h_layer(m) + sn * D;
            var gf: i32 = 0;
            for (var d: u32 = 0u; d < D; d++) {
                let gd = act_buf[gm_b + d];
                if (gd != 0) { gf += w_val[wgrn_f + d] * gd; }
            }
            wbar_f[m] = clamp(gf >> gate_sh, 0, 64);
        }

        let u_b = off_u_mid(l) + sn * D;
        for (var d: u32 = 0u; d < D; d++) {
            var af: i32 = act_buf[u_b + d] << 6u;
            for (var m: u32 = 0u; m <= l; m++) {
                let xm = act_buf[off_h_layer(m) + sn * D + d];
                if (xm != 0) {
                    let wfm = w_val[bgrn_f + m * D + d] + wbar_f[m];
                    af += wfm * xm;
                }
            }
            let v = clamp(af >> 6u, -P.act_cap, P.act_cap);
            act_buf[xf_b + d] = v;
            sum_v += v;
        }
    }

    let mu_f = sum_v >> P.proj_shift;
    var sum_abs_f: i32 = 0;
    for (var d: u32 = 0u; d < D; d++) {
        let c = act_buf[xf_b + d] - mu_f;
        act_buf[xf_b + d] = c;
        sum_abs_f += abs(c);
    }
    let mad_f = max(16, sum_abs_f >> P.proj_shift);
    for (var d: u32 = 0u; d < D; d++) {
        act_buf[xf_b + d] = clamp(mwn_golden_div_i32(act_buf[xf_b + d] << 6u, mad_f), -P.act_cap, P.act_cap);
    }
}

@compute @workgroup_size(64)
fn ffn1_fwd(@builtin(global_invocation_id) gid: vec3<u32>) {
    let idx = gid.x;
    let total = P.batch_size * P.num_nodes * P.ffn_dim;
    if (idx >= total) { return; }
    let l = P.cur_layer;
    let D = P.d_model;
    let F = P.ffn_dim;
    let f = idx % F;
    let sn = idx / F;

    let xf_b = off_xf(l) + sn * D;
    let w_row = off_wff1(l) + f * D;
    var acc: i32 = 0;
    for (var i: u32 = 0u; i < D; i++) {
        let xv = act_buf[xf_b + i];
        if (xv != 0) { acc += w_val[w_row + i] * xv; }
    }
    let pre = (acc >> (P.proj_shift + 2u)) + w_val[off_bff1(l) + f];
    act_buf[off_ff1(l) + idx] = clamp(max(0, pre), 0, min(256, P.act_cap));
}

@compute @workgroup_size(64)
fn ffn2_res_fwd(@builtin(global_invocation_id) gid: vec3<u32>) {
    let idx = gid.x;
    let total = P.batch_size * P.num_nodes * P.d_model;
    if (idx >= total) { return; }
    let l = P.cur_layer;
    let D = P.d_model;
    let F = P.ffn_dim;
    let d = idx % D;
    let sn = idx / D;

    let f_b = off_ff1(l) + sn * F;
    let w_row = off_wff2(l) + d * F;
    var acc: i32 = 0;
    for (var f: u32 = 0u; f < F; f++) {
        let fv = act_buf[f_b + f];
        if (fv != 0) { acc += w_val[w_row + f] * fv; }
    }
    let delta = (acc >> (P.ff2_shift + 1u)) + w_val[off_bff2(l) + d];
    let h_next = act_buf[off_u_mid(l) + idx] + delta;
    act_buf[off_h_layer(l + 1u) + idx] = clamp(h_next, -P.act_cap, P.act_cap);
}

@compute @workgroup_size(64)
fn readout_grn_fwd(@builtin(global_invocation_id) gid: vec3<u32>) {
    let sn = gid.x;
    if (sn >= P.batch_size * P.num_nodes) { return; }
    let D = P.d_model;
    let L = P.num_layers;
    let out_b = off_h_final() + sn * D;

    var sum_v: i32 = 0;
    if (P.enable_dca == 0u) {
        let last_b = off_h_layer(L) + sn * D;
        for (var d: u32 = 0u; d < D; d++) {
            let v = act_buf[last_b + d];
            act_buf[out_b + d] = v;
            sum_v += v;
        }
    } else {
        let bgrn_o = off_bgrn_out();
        let wgrn_o = off_wgrn_out();
        let gate_sh = P.proj_shift + 3u;
        var wbar_o: array<i32, 7>;
        for (var m: u32 = 0u; m <= L; m++) {
            let gm_b = off_h_layer(m) + sn * D;
            var go: i32 = 0;
            for (var d: u32 = 0u; d < D; d++) {
                let gd = act_buf[gm_b + d];
                if (gd != 0) { go += w_val[wgrn_o + d] * gd; }
            }
            wbar_o[m] = clamp(go >> gate_sh, 0, 64);
        }

        for (var d: u32 = 0u; d < D; d++) {
            var ao: i32 = 0;
            for (var m: u32 = 0u; m <= L; m++) {
                let xm = act_buf[off_h_layer(m) + sn * D + d];
                if (xm != 0) {
                    let wom = w_val[bgrn_o + m * D + d] + wbar_o[m];
                    ao += wom * xm;
                }
            }
            let v = clamp(ao >> 6u, -P.act_cap, P.act_cap);
            act_buf[out_b + d] = v;
            sum_v += v;
        }
    }

    let mu_o = sum_v >> P.proj_shift;
    var sum_abs_o: i32 = 0;
    for (var d: u32 = 0u; d < D; d++) {
        let c = act_buf[out_b + d] - mu_o;
        act_buf[out_b + d] = c;
        sum_abs_o += abs(c);
    }
    let mad_o = max(16, sum_abs_o >> P.proj_shift);
    for (var d: u32 = 0u; d < D; d++) {
        act_buf[out_b + d] = clamp(mwn_golden_div_i32(act_buf[out_b + d] << 6u, mad_o), -P.act_cap, P.act_cap);
    }
}

@compute @workgroup_size(64)
fn pool_and_heads_fwd(
    @builtin(workgroup_id) wid: vec3<u32>,
    @builtin(local_invocation_id) lid: vec3<u32>
) {
    let s = wid.x;
    let tid = lid.x;
    if (s >= P.batch_size) { return; }
    let N = P.num_nodes;
    let D = P.d_model;
    let A = N + 1u;
    let hf_s = off_h_final() + s * N * D;

    // 1. Dual global pooling (avg + max + argmax) across nodes in parallel over D
    for (var d: u32 = tid; d < D; d += 64u) {
        var sum_d: i32 = 0;
        var max_d: i32 = -2147483647;
        var max_i: i32 = 0;
        for (var n: u32 = 0u; n < N; n++) {
            let v = act_buf[hf_s + n * D + d];
            sum_d += v;
            if (v > max_d) {
                max_d = v;
                max_i = i32(n);
            }
        }
        act_buf[off_pool_avg() + s * D + d] = clamp(mwn_golden_div_i32(sum_d << 3u, i32(max(1u, N))), -P.act_cap, P.act_cap);
        act_buf[off_pool_max() + s * D + d] = max_d;
        act_buf[off_pool_max_idx() + s * D + d] = max_i;
    }

    // 2. Per-node policy logits + per-node aux predictions in parallel over N
    let pol_s = P.off_pol_out + s * A;
    let aux_s = P.off_aux_out + s * N;
    let wp = off_w_pol();
    let bp = w_val[off_b_pol()];
    let wa = off_w_aux();
    let ba = w_val[off_b_aux()];

    let pol_sh = select(2u, P.proj_shift - 2u, P.proj_shift > 4u);
    let aux_sh = select(3u, P.proj_shift - 1u, P.proj_shift > 4u);
    let pass_sh = P.proj_shift + 1u;
    let val_sh = P.proj_shift + 3u;
    for (var n: u32 = tid; n < N; n += 64u) {
        let hn = hf_s + n * D;
        var acc_p: i32 = 0;
        var acc_a: i32 = 0;
        for (var d: u32 = 0u; d < D; d++) {
            let hv = act_buf[hn + d];
            if (hv != 0) {
                acc_p += w_val[wp + d] * hv;
                if (P.enable_aux_head != 0u) {
                    acc_a += w_val[wa + d] * hv;
                }
            }
        }
        act_buf[pol_s + n] = (acc_p >> pol_sh) + bp;
        if (P.enable_aux_head != 0u) {
            act_buf[aux_s + n] = clamp((acc_a >> aux_sh) + ba, -128, 128);
        }
    }
    workgroupBarrier();

    // 3. Global pass logit + global value head + supervised loss gradients (thread 0)
    if (tid == 0u) {
        var acc_pass: i32 = 0;
        var acc_val: i32 = 0;
        let p_avg = off_pool_avg() + s * D;
        let p_max = off_pool_max() + s * D;
        let wpass = off_w_pass();
        let wva = off_w_val_avg();
        let wvm = off_w_val_max();
        var sum_max: i32 = 0;
        for (var d: u32 = 0u; d < D; d++) { sum_max += act_buf[p_max + d]; }
        let mu_max = sum_max >> P.proj_shift;
        for (var d: u32 = 0u; d < D; d++) {
            let va = act_buf[p_avg + d];
            let vm = act_buf[p_max + d] - mu_max;
            act_buf[p_max + d] = vm;
            acc_pass += w_val[wpass + d] * va;
            acc_val += w_val[wva + d] * va + w_val[wvm + d] * vm;
        }
        let pass_logit = (acc_pass >> pass_sh) + w_val[off_b_pass()];
        let val_pred = clamp((acc_val >> val_sh) + w_val[off_b_val()], -1024, 1024);
        act_buf[pol_s + N] = pass_logit;
        act_buf[P.off_val_out + s] = val_pred;

        if (P.eval_mode == 0u) {
            let sb = sample_idx(s) * P.words_per_sample;
            let flags = ds_buf[sb + 14u];
            let has_pol = (flags & 1u) != 0u;
            let has_aux = (flags & 4u) != 0u;
            let soft_cnt = min(4u, (flags >> 8u) & 255u);
            let gp_s = P.off_g_pol + s * A;
            for (var m: u32 = 0u; m < A; m++) { act_buf[gp_s + m] = 0; }

            // Zero-sum Top-16 legal margin hinge supporting both 1-hot and soft top-K MCTS targets
            if (has_pol && soft_cnt > 0u) {
                var target_logit: i32 = 0;
                for (var k: u32 = 0u; k < soft_cnt; k++) {
                    let tm = ds_buf[sb + 16u + k];
                    let tw = i32(ds_buf[sb + 20u + k]);
                    if (tm < A) {
                        target_logit += (act_buf[pol_s + tm] * tw) >> 8u;
                    }
                }
                let thresh = target_logit - P.pol_margin;

                // Top-16 violating legal non-primary rivals (keeps gradient sharp on 361-move boards)
                var top_m: array<u32, 16>;
                var top_s: array<i32, 16>;
                var top_cnt: u32 = 0u;
                for (var m: u32 = 0u; m < A; m++) {
                    if (!is_legal_action(sb, m)) { continue; }
                    var is_tgt = false;
                    for (var k: u32 = 0u; k < soft_cnt; k++) {
                        if (ds_buf[sb + 16u + k] == m) { is_tgt = true; break; }
                    }
                    if (is_tgt) { continue; }
                    let lm = act_buf[pol_s + m];
                    if (lm <= thresh) { continue; }
                    if (top_cnt < 16u) {
                        top_m[top_cnt] = m;
                        top_s[top_cnt] = lm;
                        top_cnt++;
                    } else {
                        var min_k: u32 = 0u;
                        var min_v: i32 = top_s[0];
                        for (var k: u32 = 1u; k < 16u; k++) {
                            if (top_s[k] < min_v) { min_v = top_s[k]; min_k = k; }
                        }
                        if (lm > min_v) {
                            top_m[min_k] = m;
                            top_s[min_k] = lm;
                        }
                    }
                }

                var neg_total: i32 = 0;
                for (var k: u32 = 0u; k < top_cnt; k++) {
                    let viol = clamp((top_s[k] - thresh) >> 4u, 1, 8);
                    act_buf[gp_s + top_m[k]] = -viol;
                    neg_total += viol;
                }
                if (neg_total > 0) {
                    var pos_rem: i32 = neg_total;
                    for (var k: u32 = 0u; k < soft_cnt; k++) {
                        let tm = ds_buf[sb + 16u + k];
                        let tw = i32(ds_buf[sb + 20u + k]);
                        if (tm < A) {
                            let share = select((neg_total * tw) >> 8u, pos_rem, k + 1u == soft_cnt);
                            act_buf[gp_s + tm] = share;
                            pos_rem -= share;
                        }
                    }
                }
            }

            // Global value gradient (outcome margin + signed score L1)
            let target_val = bitcast<i32>(ds_buf[sb + 13u]);
            let win_sign = bitcast<i32>(ds_buf[sb + 15u]);
            var gv: i32 = clamp((target_val - val_pred) >> 2u, -64, 64);
            if (win_sign != 0) {
                let signed_v = val_pred * win_sign;
                if (signed_v < 89) {
                    gv += win_sign * clamp((89 - signed_v) >> 1u, 1, 48);
                }
            }
            act_buf[P.off_g_val + s] = clamp(gv * P.val_weight, -192, 192);

            // Per-node auxiliary target gradient (e.g. ownership in [-127, +127])
            let ga_s = P.off_g_aux + s * N;
            if (P.enable_aux_head != 0u && has_aux) {
                for (var n: u32 = 0u; n < N; n++) {
                    let tgt = read_aux_target_i32(sb, n);
                    let pred = act_buf[aux_s + n];
                    let diff = clamp((tgt - pred) >> 2u, -32, 32);
                    act_buf[ga_s + n] = diff * P.aux_weight;
                }
            } else {
                for (var n: u32 = 0u; n < N; n++) { act_buf[ga_s + n] = 0; }
            }
        }
    }
}
`,Ne=`
${je}

var<workgroup> wg_i32: array<i32, 64>;
var<workgroup> wg_a: array<i32, 32>;
var<workgroup> wg_b: array<i32, 32>;
var<workgroup> wg_mix: array<i32, 2048>;

@compute @workgroup_size(64)
fn heads_bwd(
    @builtin(workgroup_id) wid: vec3<u32>,
    @builtin(local_invocation_id) lid: vec3<u32>
) {
    let s = wid.x;
    let tid = lid.x;
    if (s >= P.batch_size) { return; }
    let N = P.num_nodes;
    let D = P.d_model;
    let A = N + 1u;
    let hf_s = off_h_final() + s * N * D;
    let gf_s = off_g_final() + s * N * D;
    let gp_s = P.off_g_pol + s * A;
    let ga_s = P.off_g_aux + s * N;
    let g_pass = act_buf[gp_s + N];
    let g_val = act_buf[P.off_g_val + s];
    if (tid == 0u) {
        var gv_sum: i32 = 0;
        for (var j: u32 = 0u; j < P.batch_size; j++) {
            gv_sum += act_buf[P.off_g_val + j];
        }
        wg_i32[0] = mwn_golden_div_i32(gv_sum, i32(max(1u, P.batch_size)));
    }
    workgroupBarrier();
    let g_val_c = g_val - wg_i32[0];
    let p_avg = off_pool_avg() + s * D;
    let p_max = off_pool_max() + s * D;
    let p_idx = off_pool_max_idx() + s * D;

    // 1. Head weight gradients (parallel over D)
    for (var d: u32 = tid; d < D; d += 64u) {
        var gw_pol: i32 = 0;
        var gw_aux: i32 = 0;
        for (var n: u32 = 0u; n < N; n++) {
            let hv = act_buf[hf_s + n * D + d];
            let gp = act_buf[gp_s + n];
            if (gp != 0 && hv != 0) { gw_pol += (gp * hv) >> 2u; }
            if (P.enable_aux_head != 0u) {
                let ga = act_buf[ga_s + n];
                if (ga != 0 && hv != 0) { gw_aux += (ga * hv) >> 4u; }
            }
        }
        if (gw_pol != 0) { atomicAdd(&grad_w[off_w_pol() + d], gw_pol); }
        if (gw_aux != 0) { atomicAdd(&grad_w[off_w_aux() + d], gw_aux); }

        let va = act_buf[p_avg + d];
        let vm = act_buf[p_max + d];
        if (g_pass != 0 && va != 0) { atomicAdd(&grad_w[off_w_pass() + d], (g_pass * va) >> 2u); }
        if (g_val_c != 0) {
            if (va != 0) { atomicAdd(&grad_w[off_w_val_avg() + d], (g_val_c * va) >> 2u); }
            if (vm != 0) { atomicAdd(&grad_w[off_w_val_max() + d], (g_val_c * vm) >> 2u); }
        }
    }

    if (tid == 0u) {
        var gb_pol: i32 = 0;
        var gb_aux: i32 = 0;
        for (var n: u32 = 0u; n < N; n++) {
            gb_pol += act_buf[gp_s + n];
            gb_aux += act_buf[ga_s + n];
        }
        if (gb_pol != 0) { atomicAdd(&grad_w[off_b_pol()], gb_pol >> 2u); }
        if (g_pass != 0) { atomicAdd(&grad_w[off_b_pass()], g_pass >> 2u); }
        if (g_val != 0) { atomicAdd(&grad_w[off_b_val()], g_val >> 1u); }
        if (P.enable_aux_head != 0u && gb_aux != 0) { atomicAdd(&grad_w[off_b_aux()], gb_aux >> 5u); }
    }

    // 2. Backprop into g_h_final[s, n, d] (parallel over N * D, zero asymmetric clipping)
    let wp = off_w_pol();
    let wa = off_w_aux();
    let wpass = off_w_pass();
    let wva = off_w_val_avg();
    let wvm = off_w_val_max();
    let n_i32 = i32(max(1u, N));

    for (var nd: u32 = tid; nd < N * D; nd += 64u) {
        let n = nd / D;
        let d = nd % D;
        let gp = act_buf[gp_s + n];
        let ga = act_buf[ga_s + n];
        var g_d: i32 = (gp * w_val[wp + d]) >> 2u;
        if (P.enable_aux_head != 0u && ga != 0) {
            g_d += (ga * w_val[wa + d]) >> 3u;
        }
        let avg_share = mwn_golden_div_i32((g_pass * w_val[wpass + d] + g_val * w_val[wva + d]) << 1u, n_i32);
        g_d += avg_share;
        if (i32(n) == act_buf[p_idx + d]) {
            g_d += (g_val * w_val[wvm + d]) >> 3u;
        }
        act_buf[gf_s + nd] = clamp(g_d, -16384, 16384);
    }
}

@compute @workgroup_size(64)
fn readout_grn_bwd(@builtin(global_invocation_id) gid: vec3<u32>) {
    let sn = gid.x;
    if (sn >= P.batch_size * P.num_nodes) { return; }
    let D = P.d_model;
    let L = P.num_layers;
    let gf_b = off_g_final() + sn * D;

    if (P.enable_dca == 0u) {
        let gl_b = off_gh_layer(L) + sn * D;
        for (var d: u32 = 0u; d < D; d++) {
            act_buf[gl_b + d] = act_buf[gf_b + d];
        }
        return;
    }

    let bgrn_o = off_bgrn_out();
    let wgrn_o = off_wgrn_out();
    let gate_sh = P.proj_shift + 3u;
    for (var m: u32 = 0u; m <= L; m++) {
        let gm_b = off_h_layer(m) + sn * D;
        var go: i32 = 0;
        for (var d: u32 = 0u; d < D; d++) {
            let gd = act_buf[gm_b + d];
            if (gd != 0) { go += w_val[wgrn_o + d] * gd; }
        }
        let wbar = clamp(go >> gate_sh, 0, 64);
        var d_gate: i32 = 0;
        let ghm_b = off_gh_layer(m) + sn * D;
        for (var d: u32 = 0u; d < D; d++) {
            let gy = act_buf[gf_b + d];
            let xm = act_buf[gm_b + d];
            let wm = w_val[bgrn_o + m * D + d] + wbar;
            let gx = (gy * wm) >> 6u;
            act_buf[ghm_b + d] = clamp(gx, -16384, 16384);
            if (gy != 0 && xm != 0) {
                let dw = (gy * xm) >> 7u;
                if (dw != 0) { atomicAdd(&grad_w[bgrn_o + m * D + d], dw); }
                d_gate += dw;
            }
        }
        if (d_gate != 0 && go > 0 && (go >> gate_sh) < 64) {
            let dg = clamp(d_gate >> 3u, -32, 32);
            for (var d: u32 = 0u; d < D; d++) {
                let xm = act_buf[gm_b + d];
                if (xm != 0) {
                    let gwd = (dg * xm) >> 7u;
                    if (gwd != 0) { atomicAdd(&grad_w[wgrn_o + d], gwd); }
                }
            }
        }
    }
}

@compute @workgroup_size(64)
fn ffn2_bwd(@builtin(global_invocation_id) gid: vec3<u32>) {
    let idx = gid.x;
    let total = P.batch_size * P.num_nodes * P.ffn_dim;
    if (idx >= total) { return; }
    let l = P.cur_layer;
    let D = P.d_model;
    let F = P.ffn_dim;
    let f = idx % F;
    let sn = idx / F;

    let fv = act_buf[off_ff1(l) + idx];
    if (fv <= 0) {
        act_buf[off_g_ff1() + idx] = 0;
        return;
    }
    let gh_b = off_gh_layer(l + 1u) + sn * D;
    var acc: i32 = 0;
    for (var d: u32 = 0u; d < D; d++) {
        let gd = act_buf[gh_b + d];
        if (gd != 0) {
            let w_idx = off_wff2(l) + d * F + f;
            acc += gd * w_val[w_idx];
            let dw = (gd * fv) >> 6u;
            if (dw != 0) { atomicAdd(&grad_w[w_idx], dw); }
        }
    }
    let sh_ff2 = select(2u, P.ff2_shift - 3u, P.ff2_shift > 5u);
    act_buf[off_g_ff1() + idx] = clamp(acc >> sh_ff2, -16384, 16384);
}

@compute @workgroup_size(64)
fn ffn1_bwd(@builtin(global_invocation_id) gid: vec3<u32>) {
    let idx = gid.x;
    let total = P.batch_size * P.num_nodes * P.d_model;
    if (idx >= total) { return; }
    let l = P.cur_layer;
    let D = P.d_model;
    let F = P.ffn_dim;
    let d = idx % D;
    let sn = idx / D;

    let gh_val = act_buf[off_gh_layer(l + 1u) + idx];
    if (gh_val != 0) {
        atomicAdd(&grad_w[off_bff2(l) + d], gh_val >> 3u);
    }

    let gff_b = off_g_ff1() + sn * F;
    let xv = act_buf[off_xf(l) + idx];
    var acc: i32 = 0;
    for (var f: u32 = 0u; f < F; f++) {
        let gf = act_buf[gff_b + f];
        if (gf != 0) {
            let w_idx = off_wff1(l) + f * D + d;
            acc += gf * w_val[w_idx];
            if (xv != 0) {
                let dw = (gf * xv) >> 6u;
                if (dw != 0) { atomicAdd(&grad_w[w_idx], dw); }
            }
            if (d == 0u) {
                atomicAdd(&grad_w[off_bff1(l) + f], gf >> 3u);
            }
        }
    }
    let sh_ff1 = select(2u, P.proj_shift - 2u, P.proj_shift > 4u);
    act_buf[off_g_xf() + idx] = clamp(acc >> sh_ff1, -16384, 16384);
    act_buf[off_g_u() + idx] = clamp(gh_val, -16384, 16384);
}

@compute @workgroup_size(64)
fn grn_ffn_bwd(@builtin(global_invocation_id) gid: vec3<u32>) {
    let sn = gid.x;
    if (sn >= P.batch_size * P.num_nodes) { return; }
    let l = P.cur_layer;
    let D = P.d_model;
    let gxf_b = off_g_xf() + sn * D;
    let gu_b = off_g_u() + sn * D;

    // Residual branch u_mid -> xf always contributes +g_xf to g_u
    for (var d: u32 = 0u; d < D; d++) {
        act_buf[gu_b + d] = clamp(act_buf[gu_b + d] + act_buf[gxf_b + d], -16384, 16384);
    }
    if (P.enable_dca == 0u) { return; }

    let bgrn_f = off_bgrn(l) + 3u * 6u * D;
    let wgrn_f = off_wgrn(l) + 3u * D;
    let gate_sh = P.proj_shift + 3u;
    for (var m: u32 = 0u; m <= l; m++) {
        let gm_b = off_h_layer(m) + sn * D;
        var gf: i32 = 0;
        for (var d: u32 = 0u; d < D; d++) {
            let gd = act_buf[gm_b + d];
            if (gd != 0) { gf += w_val[wgrn_f + d] * gd; }
        }
        let wbar = clamp(gf >> gate_sh, 0, 64);
        var d_gate: i32 = 0;
        let ghm_b = off_gh_layer(m) + sn * D;
        for (var d: u32 = 0u; d < D; d++) {
            let gy = act_buf[gxf_b + d];
            let xm = act_buf[gm_b + d];
            let wm = w_val[bgrn_f + m * D + d] + wbar;
            act_buf[ghm_b + d] = clamp(act_buf[ghm_b + d] + ((gy * wm) >> 6u), -16384, 16384);
            if (gy != 0 && xm != 0) {
                let dw = (gy * xm) >> 8u;
                if (dw != 0) { atomicAdd(&grad_w[bgrn_f + m * D + d], dw); }
                d_gate += dw;
            }
        }
        if (d_gate != 0 && gf > 0 && (gf >> gate_sh) < 64) {
            let dg = clamp(d_gate >> 3u, -32, 32);
            for (var d: u32 = 0u; d < D; d++) {
                let xm = act_buf[gm_b + d];
                if (xm != 0) {
                    let gwd = (dg * xm) >> 7u;
                    if (gwd != 0) { atomicAdd(&grad_w[wgrn_f + d], gwd); }
                }
            }
        }
    }
}

@compute @workgroup_size(64)
fn wo_bwd(@builtin(global_invocation_id) gid: vec3<u32>) {
    let idx = gid.x;
    let total = P.batch_size * P.num_nodes * P.d_model;
    if (idx >= total) { return; }
    let l = P.cur_layer;
    let D = P.d_model;
    let i = idx % D;
    let sn = idx / D;

    let gu_b = off_g_u() + sn * D;
    let mv = act_buf[off_m_ctx(l) + idx];
    var acc: i32 = 0;
    for (var d: u32 = 0u; d < D; d++) {
        let gd = act_buf[gu_b + d];
        if (gd != 0) {
            let w_idx = off_wo(l) + d * D + i;
            acc += gd * w_val[w_idx];
            if (mv != 0) {
                let dw = (gd * mv) >> 6u;
                if (dw != 0) { atomicAdd(&grad_w[w_idx], dw); }
            }
        }
    }
    let gui = act_buf[gu_b + i];
    if (gui != 0) {
        atomicAdd(&grad_w[off_bo(l) + i], gui >> 3u);
        let ghl = off_gh_layer(l) + idx;
        act_buf[ghl] = clamp(act_buf[ghl] + gui, -16384, 16384);
    }
    let sh_wo = select(2u, P.proj_shift - 2u, P.proj_shift > 4u);
    act_buf[off_g_m() + idx] = clamp(acc >> sh_wo, -16384, 16384);
}

// Flash Attention Backward Pass A: computes dot_avg[t], g_Q[t], and g_brel (zero atomic contention on g_Q)
// Dispatch: (N, B * H, 1) with @workgroup_size(64)
@compute @workgroup_size(64)
fn attn_flash_bwd_dq(
    @builtin(workgroup_id) wid: vec3<u32>,
    @builtin(local_invocation_id) lid: vec3<u32>
) {
    let t = wid.x;
    let sh = wid.y;
    let tid = lid.x;
    let N = P.num_nodes;
    let H = P.num_heads;
    let Dh = P.head_dim;
    let D = P.d_model;
    if (t >= N || sh >= P.batch_size * H) { return; }

    let s = sh / H;
    let h = sh % H;
    let l = P.cur_layer;
    let q_base = off_q(l) + (s * N + t) * D + h * Dh;
    let gm_base = off_g_m() + (s * N + t) * D + h * Dh;
    let k_s_base = off_k(l) + s * N * D + h * Dh;
    let v_s_base = off_v(l) + s * N * D + h * Dh;
    let stat_b = off_attn_stat(l) + ((s * H + h) * N + t) * 3u;
    let s_max = act_buf[stat_b + 0u];
    let w_sum = max(1, act_buf[stat_b + 1u]);
    let brel_base = off_brel(l) + h * 16u;
    let rel_row = t * N;

    if (tid < Dh) {
        wg_a[tid] = act_buf[q_base + tid];
        wg_b[tid] = act_buf[gm_base + tid];
    }
    workgroupBarrier();

    // Pass 1: dot_avg = (sum_u wu * dot(g_m[t], V[u])) / w_sum
    var loc_dot_sum: i32 = 0;
    for (var u: u32 = tid; u < N; u += 64u) {
        let ku = k_s_base + u * D;
        var dot: i32 = 0;
        for (var c: u32 = 0u; c < Dh; c++) { dot += wg_a[c] * act_buf[ku + c]; }
        var rb: i32 = 0;
        if (P.enable_rel_bias != 0u) { rb = w_val[brel_base + (rel_buf[rel_row + u] & 15u)] * 4; }
        let sc = (dot >> P.qk_shift) + rb;
        let wu = golden_exp_phi256(s_max - sc, P.attn_tau);
        if (wu > 0) {
            let vu = v_s_base + u * D;
            var dau: i32 = 0;
            for (var c: u32 = 0u; c < Dh; c++) { dau += wg_b[c] * act_buf[vu + c]; }
            loc_dot_sum += wu * (dau >> 6u);
        }
    }
    wg_i32[tid] = loc_dot_sum;
    workgroupBarrier();

    for (var stride: u32 = 32u; stride > 0u; stride >>= 1u) {
        if (tid < stride) { wg_i32[tid] += wg_i32[tid + stride]; }
        workgroupBarrier();
    }
    let dot_avg = mwn_golden_div_i32(wg_i32[0], w_sum);
    if (tid == 0u) {
        act_buf[stat_b + 2u] = dot_avg;
    }
    workgroupBarrier();

    // Pass 2: accumulate g_Q[t, c] and local b_rel gradients
    let mix_row = tid * 32u;
    for (var c: u32 = 0u; c < Dh; c++) { wg_mix[mix_row + c] = 0; }
    var loc_rb: array<i32, 16>;
    for (var b: u32 = 0u; b < 16u; b++) { loc_rb[b] = 0; }

    for (var u: u32 = tid; u < N; u += 64u) {
        let ku = k_s_base + u * D;
        var dot: i32 = 0;
        for (var c: u32 = 0u; c < Dh; c++) { dot += wg_a[c] * act_buf[ku + c]; }
        let bucket = rel_buf[rel_row + u] & 15u;
        var rb: i32 = 0;
        if (P.enable_rel_bias != 0u) { rb = w_val[brel_base + bucket] * 4; }
        let sc = (dot >> P.qk_shift) + rb;
        let wu = golden_exp_phi256(s_max - sc, P.attn_tau);
        if (wu > 0) {
            let vu = v_s_base + u * D;
            var dau: i32 = 0;
            for (var c: u32 = 0u; c < Dh; c++) { dau += wg_b[c] * act_buf[vu + c]; }
            let pu = mwn_golden_div_i32(wu << 10u, w_sum);
            let d_sc = clamp((pu * ((dau >> 6u) - dot_avg)) >> 10u, -16384, 16384);
            if (d_sc != 0) {
                for (var c: u32 = 0u; c < Dh; c++) {
                    wg_mix[mix_row + c] += (d_sc * act_buf[ku + c]) >> 6u;
                }
                if (P.enable_rel_bias != 0u) {
                    loc_rb[bucket] += d_sc >> 2u;
                }
            }
        }
    }
    workgroupBarrier();

    for (var stride: u32 = 32u; stride > 0u; stride >>= 1u) {
        if (tid < stride) {
            let r_a = tid * 32u;
            let r_b = (tid + stride) * 32u;
            for (var c: u32 = 0u; c < Dh; c++) { wg_mix[r_a + c] += wg_mix[r_b + c]; }
        }
        workgroupBarrier();
    }
    if (tid < Dh) {
        let gq_off = off_g_q() + (s * N + t) * D + h * Dh + tid;
        act_buf[gq_off] = clamp(wg_mix[tid] >> 3u, -16384, 16384);
    }

    if (P.enable_rel_bias != 0u) {
        workgroupBarrier();
        for (var b: u32 = 0u; b < 16u; b++) { wg_mix[mix_row + b] = loc_rb[b]; }
        workgroupBarrier();
        for (var stride: u32 = 32u; stride > 0u; stride >>= 1u) {
            if (tid < stride) {
                let r_a = tid * 32u;
                let r_b = (tid + stride) * 32u;
                for (var b: u32 = 0u; b < 16u; b++) { wg_mix[r_a + b] += wg_mix[r_b + b]; }
            }
            workgroupBarrier();
        }
        if (tid < 16u && wg_mix[tid] != 0) {
            atomicAdd(&grad_w[brel_base + tid], wg_mix[tid]);
        }
    }
}

// Flash Attention Backward Pass B: computes g_K[u] and g_V[u] (zero atomic contention on g_K/g_V)
// Dispatch: (N, B * H, 1) with @workgroup_size(64)
@compute @workgroup_size(64)
fn attn_flash_bwd_dkv(
    @builtin(workgroup_id) wid: vec3<u32>,
    @builtin(local_invocation_id) lid: vec3<u32>
) {
    let u = wid.x;
    let sh = wid.y;
    let tid = lid.x;
    let N = P.num_nodes;
    let H = P.num_heads;
    let Dh = P.head_dim;
    let D = P.d_model;
    if (u >= N || sh >= P.batch_size * H) { return; }

    let s = sh / H;
    let h = sh % H;
    let l = P.cur_layer;
    let k_base = off_k(l) + (s * N + u) * D + h * Dh;
    let v_base = off_v(l) + (s * N + u) * D + h * Dh;
    let q_s_base = off_q(l) + s * N * D + h * Dh;
    let gm_s_base = off_g_m() + s * N * D + h * Dh;
    let stat_sh = off_attn_stat(l) + (s * H + h) * N * 3u;
    let brel_base = off_brel(l) + h * 16u;

    if (tid < Dh) {
        wg_a[tid] = act_buf[k_base + tid];
        wg_b[tid] = act_buf[v_base + tid];
    }
    workgroupBarrier();

    let mix_row = tid * 32u;

    // 1. Reduce g_V[u, c]
    for (var c: u32 = 0u; c < Dh; c++) { wg_mix[mix_row + c] = 0; }
    for (var t: u32 = tid; t < N; t += 64u) {
        let qt = q_s_base + t * D;
        var dot: i32 = 0;
        for (var c: u32 = 0u; c < Dh; c++) { dot += act_buf[qt + c] * wg_a[c]; }
        var rb: i32 = 0;
        if (P.enable_rel_bias != 0u) { rb = w_val[brel_base + (rel_buf[t * N + u] & 15u)] * 4; }
        let sc = (dot >> P.qk_shift) + rb;
        let sb = stat_sh + t * 3u;
        let wu = golden_exp_phi256(act_buf[sb + 0u] - sc, P.attn_tau);
        if (wu > 0) {
            let pu = mwn_golden_div_i32(wu << 10u, max(1, act_buf[sb + 1u]));
            let gmt = gm_s_base + t * D;
            for (var c: u32 = 0u; c < Dh; c++) {
                wg_mix[mix_row + c] += (pu * act_buf[gmt + c]) >> 10u;
            }
        }
    }
    workgroupBarrier();

    for (var stride: u32 = 32u; stride > 0u; stride >>= 1u) {
        if (tid < stride) {
            let r_a = tid * 32u;
            let r_b = (tid + stride) * 32u;
            for (var c: u32 = 0u; c < Dh; c++) { wg_mix[r_a + c] += wg_mix[r_b + c]; }
        }
        workgroupBarrier();
    }
    if (tid < Dh) {
        let gv_off = off_g_v() + (s * N + u) * D + h * Dh + tid;
        act_buf[gv_off] = clamp(wg_mix[tid], -16384, 16384);
    }
    workgroupBarrier();

    // 2. Reuse wg_mix to reduce g_K[u, c] (keeps shared mem <= 10 KB for max GPU occupancy)
    for (var c: u32 = 0u; c < Dh; c++) { wg_mix[mix_row + c] = 0; }
    for (var t: u32 = tid; t < N; t += 64u) {
        let qt = q_s_base + t * D;
        var dot: i32 = 0;
        for (var c: u32 = 0u; c < Dh; c++) { dot += act_buf[qt + c] * wg_a[c]; }
        var rb: i32 = 0;
        if (P.enable_rel_bias != 0u) { rb = w_val[brel_base + (rel_buf[t * N + u] & 15u)] * 4; }
        let sc = (dot >> P.qk_shift) + rb;
        let sb = stat_sh + t * 3u;
        let wu = golden_exp_phi256(act_buf[sb + 0u] - sc, P.attn_tau);
        if (wu > 0) {
            let gmt = gm_s_base + t * D;
            var dau: i32 = 0;
            for (var c: u32 = 0u; c < Dh; c++) { dau += act_buf[gmt + c] * wg_b[c]; }
            let pu = mwn_golden_div_i32(wu << 10u, max(1, act_buf[sb + 1u]));
            let d_sc = clamp((pu * ((dau >> 6u) - act_buf[sb + 2u])) >> 10u, -16384, 16384);
            if (d_sc != 0) {
                for (var c: u32 = 0u; c < Dh; c++) {
                    wg_mix[mix_row + c] += (d_sc * act_buf[qt + c]) >> 6u;
                }
            }
        }
    }
    workgroupBarrier();

    for (var stride: u32 = 32u; stride > 0u; stride >>= 1u) {
        if (tid < stride) {
            let r_a = tid * 32u;
            let r_b = (tid + stride) * 32u;
            for (var c: u32 = 0u; c < Dh; c++) { wg_mix[r_a + c] += wg_mix[r_b + c]; }
        }
        workgroupBarrier();
    }
    if (tid < Dh) {
        let gk_off = off_g_k() + (s * N + u) * D + h * Dh + tid;
        act_buf[gk_off] = clamp(wg_mix[tid] >> 3u, -16384, 16384);
    }
}

@compute @workgroup_size(64)
fn qkv_bwd(@builtin(global_invocation_id) gid: vec3<u32>) {
    let idx = gid.x;
    let total = P.batch_size * P.num_nodes * P.d_model;
    if (idx >= total) { return; }
    let l = P.cur_layer;
    let D = P.d_model;
    let i = idx % D;
    let sn = idx / D;

    let gq_b = off_g_q() + sn * D;
    let gk_b = off_g_k() + sn * D;
    let gv_b = off_g_v() + sn * D;
    let xqi = act_buf[off_xq(l) + idx];
    let xki = act_buf[off_xk(l) + idx];
    let xvi = act_buf[off_xv(l) + idx];

    var aq: i32 = 0;
    var ak: i32 = 0;
    var av: i32 = 0;
    for (var d: u32 = 0u; d < D; d++) {
        let gqd = act_buf[gq_b + d];
        let gkd = act_buf[gk_b + d];
        let gvd = act_buf[gv_b + d];
        if (gqd != 0) {
            let wqi = off_wq(l) + d * D + i;
            aq += gqd * w_val[wqi];
            if (xqi != 0) {
                let dw = (gqd * xqi) >> 7u;
                if (dw != 0) { atomicAdd(&grad_w[wqi], dw); }
            }
        }
        if (gkd != 0) {
            let wki = off_wk(l) + d * D + i;
            ak += gkd * w_val[wki];
            if (xki != 0) {
                let dw = (gkd * xki) >> 7u;
                if (dw != 0) { atomicAdd(&grad_w[wki], dw); }
            }
        }
        if (gvd != 0) {
            let wvi = off_wv(l) + d * D + i;
            av += gvd * w_val[wvi];
            if (xvi != 0) {
                let dw = (gvd * xvi) >> 7u;
                if (dw != 0) { atomicAdd(&grad_w[wvi], dw); }
            }
        }
    }

    let gqi = act_buf[gq_b + i];
    let gki = act_buf[gk_b + i];
    let gvi = act_buf[gv_b + i];
    if (gqi != 0) { atomicAdd(&grad_w[off_bq(l) + i], gqi >> 2u); }
    if (gki != 0) { atomicAdd(&grad_w[off_bk(l) + i], gki >> 2u); }
    if (gvi != 0) { atomicAdd(&grad_w[off_bv(l) + i], gvi >> 2u); }

    let sh_qkv = select(2u, P.proj_shift - 2u, P.proj_shift > 4u);
    act_buf[off_g_xq() + idx] = clamp(aq >> sh_qkv, -16384, 16384);
    act_buf[off_g_xk() + idx] = clamp(ak >> sh_qkv, -16384, 16384);
    act_buf[off_g_xv() + idx] = clamp(av >> sh_qkv, -16384, 16384);
}

@compute @workgroup_size(64)
fn grn_qkv_bwd(@builtin(global_invocation_id) gid: vec3<u32>) {
    let sn = gid.x;
    if (sn >= P.batch_size * P.num_nodes) { return; }
    let l = P.cur_layer;
    let D = P.d_model;
    let gxq_b = off_g_xq() + sn * D;
    let gxk_b = off_g_xk() + sn * D;
    let gxv_b = off_g_xv() + sn * D;

    if (P.enable_dca == 0u) {
        let ghl = off_gh_layer(l) + sn * D;
        for (var d: u32 = 0u; d < D; d++) {
            let sum_g = act_buf[ghl + d] + act_buf[gxq_b + d] + act_buf[gxk_b + d] + act_buf[gxv_b + d];
            act_buf[ghl + d] = clamp(sum_g, -16384, 16384);
        }
        return;
    }

    let bgrn_b = off_bgrn(l);
    let wgrn_b = off_wgrn(l);
    let gate_sh = P.proj_shift + 3u;
    for (var m: u32 = 0u; m <= l; m++) {
        let gm_b = off_h_layer(m) + sn * D;
        var gq: i32 = 0;
        var gk: i32 = 0;
        var gv: i32 = 0;
        for (var d: u32 = 0u; d < D; d++) {
            let gd = act_buf[gm_b + d];
            if (gd != 0) {
                gq += w_val[wgrn_b + 0u * D + d] * gd;
                gk += w_val[wgrn_b + 1u * D + d] * gd;
                gv += w_val[wgrn_b + 2u * D + d] * gd;
            }
        }
        let wbq = clamp(gq >> gate_sh, 0, 64);
        let wbk = clamp(gk >> gate_sh, 0, 64);
        let wbv = clamp(gv >> gate_sh, 0, 64);
        var dgq: i32 = 0;
        var dgk: i32 = 0;
        var dgv: i32 = 0;
        let ghm_b = off_gh_layer(m) + sn * D;
        for (var d: u32 = 0u; d < D; d++) {
            let xm = act_buf[gm_b + d];
            let yq = act_buf[gxq_b + d];
            let yk = act_buf[gxk_b + d];
            let yv = act_buf[gxv_b + d];
            let wqm = w_val[bgrn_b + (0u * 6u + m) * D + d] + wbq;
            let wkm = w_val[bgrn_b + (1u * 6u + m) * D + d] + wbk;
            let wvm = w_val[bgrn_b + (2u * 6u + m) * D + d] + wbv;
            let gx = ((yq * wqm) + (yk * wkm) + (yv * wvm)) >> 6u;
            act_buf[ghm_b + d] = clamp(act_buf[ghm_b + d] + gx, -16384, 16384);
            if (xm != 0) {
                let dwq = (yq * xm) >> 8u;
                let dwk = (yk * xm) >> 8u;
                let dwv = (yv * xm) >> 8u;
                if (dwq != 0) { atomicAdd(&grad_w[bgrn_b + (0u * 6u + m) * D + d], dwq); dgq += dwq; }
                if (dwk != 0) { atomicAdd(&grad_w[bgrn_b + (1u * 6u + m) * D + d], dwk); dgk += dwk; }
                if (dwv != 0) { atomicAdd(&grad_w[bgrn_b + (2u * 6u + m) * D + d], dwv); dgv += dwv; }
            }
        }
        let act_q = (dgq != 0 && gq > 0 && (gq >> gate_sh) < 64);
        let act_k = (dgk != 0 && gk > 0 && (gk >> gate_sh) < 64);
        let act_v = (dgv != 0 && gv > 0 && (gv >> gate_sh) < 64);
        if (act_q || act_k || act_v) {
            let sq = select(0, clamp(dgq >> 3u, -32, 32), act_q);
            let sk = select(0, clamp(dgk >> 3u, -32, 32), act_k);
            let sv = select(0, clamp(dgv >> 3u, -32, 32), act_v);
            for (var d: u32 = 0u; d < D; d++) {
                let xm = act_buf[gm_b + d];
                if (xm != 0) {
                    if (sq != 0) { atomicAdd(&grad_w[wgrn_b + 0u * D + d], (sq * xm) >> 7u); }
                    if (sk != 0) { atomicAdd(&grad_w[wgrn_b + 1u * D + d], (sk * xm) >> 7u); }
                    if (sv != 0) { atomicAdd(&grad_w[wgrn_b + 2u * D + d], (sv * xm) >> 7u); }
                }
            }
        }
    }
}

@compute @workgroup_size(64)
fn emb_bwd(@builtin(global_invocation_id) gid: vec3<u32>) {
    let idx = gid.x;
    let total = P.batch_size * P.num_nodes * P.d_model;
    if (idx >= total) { return; }
    let D = P.d_model;
    let d = idx % D;
    let sn = idx / D;
    let n = sn % P.num_nodes;
    let s = sn / P.num_nodes;
    let gh = act_buf[off_gh_layer(0u) + idx];
    if (gh == 0) { return; }

    let gb = gh >> 5u;
    if (gb != 0) { atomicAdd(&grad_w[P.off_b_emb + d], gb); }
    let sb = sample_idx(s) * P.words_per_sample;
    let feat_mask = ds_buf[sb + 24u + n];
    let F = P.num_feats;
    let g_sc = gh >> 4u;
    if (g_sc != 0) {
        for (var f: u32 = 0u; f < F; f++) {
            if (((feat_mask >> f) & 1u) != 0u) {
                atomicAdd(&grad_w[P.off_w_emb + f * D + d], g_sc);
            }
        }
    }
}

@compute @workgroup_size(64)
fn zero_grad_w(@builtin(global_invocation_id) gid: vec3<u32>) {
    let i = gid.x;
    if (i < P.total_w_cells) {
        atomicStore(&grad_w[i], 0);
    }
}

@compute @workgroup_size(64)
fn zero_gh_all(@builtin(global_invocation_id) gid: vec3<u32>) {
    let i = gid.x;
    let total = (P.num_layers + 2u) * P.max_b * P.num_nodes * P.d_model;
    if (i < total) {
        act_buf[P.off_g_h_all + i] = 0;
    }
}

@compute @workgroup_size(64)
fn update_weights(@builtin(global_invocation_id) gid: vec3<u32>) {
    let wi = gid.x;
    if (wi >= P.total_w_cells) { return; }
    let g = atomicLoad(&grad_w[wi]);
    if (g == 0) { return; }

    var lr_mult: i32 = P.div_attn;
    var step_cap: i32 = P.cap_body;
    if (wi < P.off_layers_w) {
        lr_mult = select(P.div_in, P.div_in * 4, wi >= P.off_b_emb);
        step_cap = P.cap_in;
    } else if (wi >= P.off_heads_w) {
        let w_pol_start = off_w_pol();
        let b_pol_idx = off_b_pol();
        let w_pass_start = off_w_pass();
        let b_pass_idx = off_b_pass();
        let w_val_start = off_w_val_avg();
        let b_val_idx = off_b_val();
        let b_aux_idx = off_b_aux();
        if (wi < w_pol_start) {
            lr_mult = P.div_attn;
            step_cap = P.cap_body;
        } else if (wi == b_val_idx) {
            lr_mult = 1;
            step_cap = 6;
        } else if (wi == b_pol_idx || wi == b_pass_idx || wi == b_aux_idx) {
            lr_mult = P.div_head * 4;
            step_cap = 2;
        } else {
            lr_mult = P.div_head;
            step_cap = P.cap_head;
        }
    } else {
        let l_idx = (wi - P.off_layers_w) / P.layer_w_stride;
        let rel = (wi - P.off_layers_w) % P.layer_w_stride;
        let ffn_rel_start = off_wff1(0u) - P.off_layers_w;
        if (rel >= ffn_rel_start) {
            lr_mult = P.div_ffn;
        }
        // Damp layer bias vectors (b_q, b_k, b_v, b_o, b_ff1, b_ff2) by 4x to prevent common-mode drift
        let is_bias =
            (wi >= off_bq(l_idx) && wi < off_wk(l_idx)) ||
            (wi >= off_bk(l_idx) && wi < off_wv(l_idx)) ||
            (wi >= off_bv(l_idx) && wi < off_wo(l_idx)) ||
            (wi >= off_bo(l_idx) && wi < off_brel(l_idx)) ||
            (wi >= off_bff1(l_idx) && wi < off_wff2(l_idx)) ||
            (wi >= off_bff2(l_idx));
        if (is_bias) {
            lr_mult = lr_mult * 4;
            step_cap = 2;
        }
    }

    // Pure-integer Golden L1-RMSProp (identical to GoldenCausalTransformerWebGPU):
    // Per-weight EMA of |g| stored in rem_buf[total_w_cells + wi] makes learning rate
    // completely invariant to token count N, batch size B, and layer depth L.
    let ema_idx = P.total_w_cells + wi;
    let abs_g = abs(g);
    var ema = rem_buf[ema_idx];
    if (ema <= 0) {
        ema = abs_g;
    } else {
        ema = max(1, ema - ((ema + 4) >> 3u) + ((abs_g + 4) >> 3u));
    }
    rem_buf[ema_idx] = ema;

    var eff_div = max(64, ema * max(1, lr_mult));
    if (wi == off_b_val()) {
        eff_div = max(32, ema >> 1u);
    }
    let acc = rem_buf[wi] + g;
    let qr = mwn_golden_divrem_i32(acc, eff_div);
    let q = qr.x;
    if (q != 0) {
        rem_buf[wi] = qr.y;
        let dir = select(-1, 1, q > 0);
        let ord = clamp(fib_ord_floor(abs(q)), 2, max(2, step_cap));
        let next_c = reshape_dirty_cell(w_packed[wi], dir, ord, P.max_weight_ord, P.dirty_slots);
        w_packed[wi] = next_c;
        w_val[wi] = eval_dirty_cell(next_c, P.dirty_slots);
    } else {
        rem_buf[wi] = acc;
    }
}
`,Pe=class e{constructor(e,t={}){this.device=e,this.config={...pe,...t},this._pipelines=null,this._buffers=null,this._layout=null,this._trainSamples=[],this._valSamples=[],this._testSamples=[],this._relIdx=null,this._snapPacked=null,this._snapVal=null,this._ringHost=new Uint32Array(64*he/4)}applyHyperparams(e={}){for(let t of[`polMargin`,`valWeight`,`auxWeight`,`attnTau`,`gradDivHeadOrd`,`gradDivAttnOrd`,`gradDivFfnOrd`,`gradDivInOrd`,`stepCapHead`,`stepCapBody`,`stepCapIn`,`dirtySlots`,`maxWeightOrd`])e[t]!==void 0&&(this.config[t]=e[t])}async initPipelines(){if(this._pipelines)return;let e=this.device,t=e.createBindGroupLayout({entries:[{binding:0,visibility:GPUShaderStage.COMPUTE,buffer:{type:`uniform`,hasDynamicOffset:!0}},{binding:1,visibility:GPUShaderStage.COMPUTE,buffer:{type:`read-only-storage`}},{binding:2,visibility:GPUShaderStage.COMPUTE,buffer:{type:`read-only-storage`}},{binding:3,visibility:GPUShaderStage.COMPUTE,buffer:{type:`storage`}},{binding:4,visibility:GPUShaderStage.COMPUTE,buffer:{type:`storage`}},{binding:5,visibility:GPUShaderStage.COMPUTE,buffer:{type:`storage`}},{binding:6,visibility:GPUShaderStage.COMPUTE,buffer:{type:`storage`}},{binding:7,visibility:GPUShaderStage.COMPUTE,buffer:{type:`storage`}}]}),n=e.createPipelineLayout({bindGroupLayouts:[t]}),r=e.createShaderModule({code:Me}),i=e.createShaderModule({code:Ne}),a=(t,r)=>e.createComputePipeline({layout:n,compute:{module:t,entryPoint:r}});this._pipelines={bgl:t,embFwd:a(r,`emb_fwd`),grnQkvFwd:a(r,`grn_qkv_fwd`),qkvFwd:a(r,`qkv_fwd`),attnFlashFwd:a(r,`attn_flash_fwd`),woResFwd:a(r,`wo_res_fwd`),grnFfnFwd:a(r,`grn_ffn_fwd`),ffn1Fwd:a(r,`ffn1_fwd`),ffn2ResFwd:a(r,`ffn2_res_fwd`),readoutGrnFwd:a(r,`readout_grn_fwd`),poolHeadsFwd:a(r,`pool_and_heads_fwd`),headsBwd:a(i,`heads_bwd`),readoutGrnBwd:a(i,`readout_grn_bwd`),ffn2Bwd:a(i,`ffn2_bwd`),ffn1Bwd:a(i,`ffn1_bwd`),grnFfnBwd:a(i,`grn_ffn_bwd`),woBwd:a(i,`wo_bwd`),attnBwdDq:a(i,`attn_flash_bwd_dq`),attnBwdDkv:a(i,`attn_flash_bwd_dkv`),qkvBwd:a(i,`qkv_bwd`),grnQkvBwd:a(i,`grn_qkv_bwd`),embBwd:a(i,`emb_bwd`),zeroGradW:a(i,`zero_grad_w`),zeroGhAll:a(i,`zero_gh_all`),updateWeights:a(i,`update_weights`)}}_computeLayout(e,t){let n=e|0,r=Math.min(32,Math.max(1,(t.numNodeFeatures??32)|0)),i=(t.dModel??64)|0,a=(t.numHeads??4)|0,o=i/a|0;if(o*a!==i||o>32)throw Error(`GoldenBidirectionalTransformerWebGPU: dModel=${i} must be divisible by numHeads=${a} with headDim <= 32`);let s=(t.ffnDim??i*2)|0,c=Math.max(1,Math.min(6,(t.numLayers??3)|0)),l=n+1,u=0+r*i,d=u+i,f=4*(i*i+i)+a*16+24*i+4*i+s*i+s+i*s+i,p=d+c*f,m=p+(7*i+i+i+1+i+1+2*i+1+i+1),h=(c+2)*n*i+c*(9*n*i+n*s+a*n*3+n*3)+(c+2)*n*i+(n*s+9*n*i)+3*i+2*l+2+2*n,g=Math.max(1,Math.floor(ge/(h*4))),_=Math.max(1,(t.batchSize??32)|0),v=Math.max(_,(t.maxEvalChunk??64)|0),y=Math.min(v,g),b=Math.min(_,y),x=y,S=0+(c+2)*y*n*i,C=9*y*n*i+y*n*s+y*a*n*3+y*n*3,w=S+c*C,T=w+(c+2)*y*n*i,E=T+(y*n*s+9*y*n*i),D=E+3*y*i,O=D+y*l,k=O+y,ee=k+y*n,te=ee+y*l,A=te+y;return{N:n,A:l,F_in:r,D:i,H:a,Dh:o,F:s,L:c,offWEmb:0,offBEmb:u,offLayersW:d,layerWStride:f,offHeadsW:p,totalWeights:m,maxB:y,trainB:b,evalChunk:x,offHAll:0,offLayerAct:S,layerActStride:C,offGHAll:w,offBwdScratch:T,offPool:E,offPolOut:D,offValOut:O,offAuxOut:k,offGPol:ee,offGVal:te,offGAux:A,totalActWords:A+y*n,projShift:ve(i),ff2Shift:ve(s),qkShift:Math.max(8,ve(o)+6)}}_initWeightsHost(e,t){let n=_e(t.seed??1597),r=new Uint32Array(e.totalWeights*4),i=new Int32Array(e.totalWeights),a=(e,t,n)=>{!t||n<2||(r[e*4]=R(t,n),i[e]=t>0?y[n]:-y[n])},o=()=>n()&1?-1:1;for(let t=0;t<e.F_in*e.D;t++)n()&3&&a(e.offWEmb+t,o(),4+(n()&1));for(let t=0;t<e.L;t++){let r=e.offLayersW+t*e.layerWStride,i=r+e.D*e.D+e.D,s=i+e.D*e.D+e.D,c=s+e.D*e.D+e.D,l=c+e.D*e.D+e.D,u=l+e.H*16,d=u+24*e.D+4*e.D,f=d+e.F*e.D+e.F;for(let t=0;t<e.D;t++)for(let l=0;l<e.D;l++){let u=t*e.D+l;t===l?(a(r+u,1,6),a(i+u,1,6),a(s+u,1,6),a(c+u,1,5)):n()%7==0&&(a(r+u,o(),3),a(i+u,o(),3),a(s+u,o(),3),a(c+u,o(),3))}for(let t=0;t<e.H;t++)a(l+t*16+0,1,4),a(l+t*16+1,1,5),a(l+t*16+2,1,4),a(l+t*16+3,1,3),a(l+t*16+4,1,3);for(let n=0;n<4;n++)for(let r=0;r<e.D;r++)a(u+(n*6+t)*e.D+r,1,10),t>0&&a(u+(n*6+0)*e.D+r,1,6);for(let t=0;t<e.F;t++)for(let r=0;r<e.D;r++)n()&3||a(d+t*e.D+r,o(),4);for(let t=0;t<e.D;t++)for(let r=0;r<e.F;r++)n()&3||a(f+t*e.F+r,o(),4)}let s=e.offHeadsW;for(let t=0;t<e.D;t++){a(s+e.L*e.D+t,1,10),a(s+0*e.D+t,1,7);for(let n=1;n<e.L;n++)a(s+n*e.D+t,1,6)}let c=s+7*e.D+e.D;c+e.D+1+e.D+1+e.D+e.D+1;for(let t=0;t<e.D;t++)a(c+t,o(),3);return{wPacked:r,wVal:i}}_destroyDynamicBuffers(){let e=this._buffers;if(e)for(let t of[`relBuf`,`actBuf`,`trainDsBuf`,`valDsBuf`,`testDsBuf`,`inferDsBuf`,`readPolBuf`,`readValBuf`,`readAuxBuf`])e[t]&&(e[t].destroy(),e[t]=null)}_allocAndBindTopology(e,t,n,r,i=null){let a=this.device,o=this.config,s=this._computeLayout(e.numNodes,o);this._layout=s,this._trainSamples=t||[],this._valSamples=n||[],this._testSamples=r||[],this._relIdx=Oe(e);let c=(e,t,n=null)=>{let r=Math.max(16,e+15&-16),i=a.createBuffer({size:r,usage:t});return n&&a.queue.writeBuffer(i,0,n),i},l=!!(this._buffers?.wPackedBuf&&!i);l?this._destroyDynamicBuffers():this.destroy();let u,d,f,p,m;if(l)({wPackedBuf:u,wValBuf:d,remBuf:f,gradWBuf:p,paramsRingBuf:m}=this._buffers),a.queue.writeBuffer(f,0,new Int32Array(s.totalWeights*2));else{let e=i||this._initWeightsHost(s,o);u=c(s.totalWeights*16,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST|GPUBufferUsage.COPY_SRC,e.wPacked),d=c(s.totalWeights*4,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST|GPUBufferUsage.COPY_SRC,e.wVal),f=c(s.totalWeights*8,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST),p=c(s.totalWeights*4,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST),m=c(64*he,GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST)}let h=c(this._relIdx.byteLength,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST,this._relIdx),g=c(s.totalActWords*4,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST),_=Ae(this._trainSamples,s.N),v=Ae(this._valSamples,s.N),y=Ae(this._testSamples,s.N),b=c(_.data.byteLength,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST,_.data),x=c(v.data.byteLength,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST,v.data),S=c(y.data.byteLength,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST,y.data),C=Math.max(s.evalChunk,64),w=c(C*_.wordsPerSample*4,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST),T=c(s.evalChunk*s.A*4,GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ),E=c(s.evalChunk*4,GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ),D=c(s.evalChunk*s.N*4,GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ),O=e=>a.createBindGroup({layout:this._pipelines.bgl,entries:[{binding:0,resource:{buffer:m,size:me*4}},{binding:1,resource:{buffer:e}},{binding:2,resource:{buffer:h}},{binding:3,resource:{buffer:u}},{binding:4,resource:{buffer:d}},{binding:5,resource:{buffer:f}},{binding:6,resource:{buffer:g}},{binding:7,resource:{buffer:p}}]});this._buffers={wPackedBuf:u,wValBuf:d,remBuf:f,gradWBuf:p,paramsRingBuf:m,relBuf:h,actBuf:g,trainDsBuf:b,valDsBuf:x,testDsBuf:S,inferDsBuf:w,inferCapSamples:C,readPolBuf:T,readValBuf:E,readAuxBuf:D,wordsPerSample:_.wordsPerSample,bgTrain:O(b),bgVal:O(x),bgTest:O(S),bgInfer:O(w)}}setup(e,t=[],n=[],r=[],i={}){Object.assign(this.config,i),this._allocAndBindTopology(e,t,n,r,null)}async swapTopologyAndDatasets(e,t=[],n=[],r=[],i={}){Object.assign(this.config,i),this._allocAndBindTopology(e,t,n,r,null)}async swapTopologyInference(e,t={}){return this.swapTopologyAndDatasets(e,[],[],[],t)}_writeParamsSlot(e,t,n){let r=this._layout,i=this.config,a=t*he/4,o=e,s=new Int32Array(e.buffer,e.byteOffset,e.length);o[a+0]=r.N,o[a+1]=r.F_in,o[a+2]=r.D,o[a+3]=r.H,o[a+4]=r.Dh,o[a+5]=r.F,o[a+6]=r.L,o[a+7]=n.curLayer??0,o[a+8]=n.batchSize,o[a+9]=n.batchOffset,o[a+10]=Math.max(1,n.dsCount),o[a+11]=this._buffers.wordsPerSample,o[a+12]=+!!n.evalMode,o[a+13]=+!!i.enableDCA,o[a+14]=+!!i.enableRelBias,o[a+15]=+!!i.enableAuxHead,o[a+16]=Math.max(2,Math.min(16,i.dirtySlots|0)),s[a+17]=i.maxWeightOrd|0,s[a+18]=i.actCap|0,s[a+19]=i.attnTau|0,s[a+20]=i.polMargin|0,s[a+21]=i.valWeight|0,s[a+22]=i.auxWeight|0,o[a+23]=r.projShift,o[a+24]=r.qkShift,o[a+25]=r.ff2Shift,s[a+26]=n.divHead,s[a+27]=n.divAttn,s[a+28]=n.divFfn,s[a+29]=n.divIn,s[a+30]=n.capHead,s[a+31]=n.capBody,s[a+32]=n.capIn,o[a+33]=n.epochSeed??1,o[a+34]=n.coprimeStep??1,o[a+35]=r.totalWeights,o[a+36]=r.offWEmb,o[a+37]=r.offBEmb,o[a+38]=r.offLayersW,o[a+39]=r.layerWStride,o[a+40]=r.offHeadsW,o[a+41]=r.offHAll,o[a+42]=r.offLayerAct,o[a+43]=r.layerActStride,o[a+44]=r.offGHAll,o[a+45]=r.offBwdScratch,o[a+46]=r.offPool,o[a+47]=r.offPolOut,o[a+48]=r.offValOut,o[a+49]=r.offAuxOut,o[a+50]=r.offGPol,o[a+51]=r.offGVal,o[a+52]=r.offGAux,o[a+53]=r.maxB}_encodeForwardPass(e,t,n,r){let i=this._layout,a=this._pipelines,o=Math.ceil(r*i.N*i.D/64),s=Math.ceil(r*i.N/64),c=Math.ceil(r*i.N*i.F/64);e.setBindGroup(0,t,[n*he]),e.setPipeline(a.embFwd),e.dispatchWorkgroups(o);for(let l=0;l<i.L;l++)e.setBindGroup(0,t,[(n+l)*he]),e.setPipeline(a.grnQkvFwd),e.dispatchWorkgroups(s),e.setPipeline(a.qkvFwd),e.dispatchWorkgroups(o),e.setPipeline(a.attnFlashFwd),e.dispatchWorkgroups(i.N,r*i.H),e.setPipeline(a.woResFwd),e.dispatchWorkgroups(o),e.setPipeline(a.grnFfnFwd),e.dispatchWorkgroups(s),e.setPipeline(a.ffn1Fwd),e.dispatchWorkgroups(c),e.setPipeline(a.ffn2ResFwd),e.dispatchWorkgroups(o);e.setBindGroup(0,t,[n*he]),e.setPipeline(a.readoutGrnFwd),e.dispatchWorkgroups(s),e.setPipeline(a.poolHeadsFwd),e.dispatchWorkgroups(r)}async trainEpoch(e=1,t={}){let n=this.device,r=this._layout,i=this._pipelines,a=this._buffers,o=this.config,s=this._trainSamples.length;if(s===0)return{trainMs:0,steps:0};let c=Math.max(1,t.totalEpochs??10),l=e>Math.floor(c*.7)?2:0,u=Math.max(2,(o.lrMultHead??Math.max(2,(o.gradDivHeadOrd|0)-11))+l),d=Math.max(6,(o.lrMultAttn??Math.max(8,(o.gradDivAttnOrd|0)-4))+l*2),f=Math.max(4,(o.lrMultFfn??Math.max(6,(o.gradDivFfnOrd|0)-7))+l*2),p=Math.max(4,(o.lrMultIn??Math.max(6,(o.gradDivInOrd|0)-7))+l*2),m=o.stepCapHead|0,h=o.stepCapBody|0,g=o.stepCapIn|0,_=37,v=(e,t)=>t===0?e:v(t,e%t);for(;s>1&&v(_,s)!==1;)_+=2;let y=(e*2654435761^(o.seed??1597))>>>0,b=performance.now(),x=0,S=this._ringHost;for(let e=0;e<s;e+=r.trainB){let t=Math.min(r.trainB,s-e);for(let n=0;n<r.L;n++)this._writeParamsSlot(S,n,{curLayer:n,batchSize:t,batchOffset:e,dsCount:s,evalMode:!1,divHead:u,divAttn:d,divFfn:f,divIn:p,capHead:m,capBody:h,capIn:g,epochSeed:y,coprimeStep:_});n.queue.writeBuffer(a.paramsRingBuf,0,S.subarray(0,r.L*he/4));let o=Math.ceil(t*r.N*r.D/64),c=Math.ceil(t*r.N/64),l=Math.ceil(t*r.N*r.F/64),v=Math.ceil(r.totalWeights/64),b=Math.ceil((r.L+2)*r.maxB*r.N*r.D/64),C=n.createCommandEncoder(),w=C.beginComputePass();w.setBindGroup(0,a.bgTrain,[0]),w.setPipeline(i.zeroGradW),w.dispatchWorkgroups(v),w.setPipeline(i.zeroGhAll),w.dispatchWorkgroups(b),this._encodeForwardPass(w,a.bgTrain,0,t),w.setBindGroup(0,a.bgTrain,[0]),w.setPipeline(i.headsBwd),w.dispatchWorkgroups(t),w.setPipeline(i.readoutGrnBwd),w.dispatchWorkgroups(c);for(let e=r.L-1;e>=0;e--)w.setBindGroup(0,a.bgTrain,[e*he]),w.setPipeline(i.ffn2Bwd),w.dispatchWorkgroups(l),w.setPipeline(i.ffn1Bwd),w.dispatchWorkgroups(o),w.setPipeline(i.grnFfnBwd),w.dispatchWorkgroups(c),w.setPipeline(i.woBwd),w.dispatchWorkgroups(o),w.setPipeline(i.attnBwdDq),w.dispatchWorkgroups(r.N,t*r.H),w.setPipeline(i.attnBwdDkv),w.dispatchWorkgroups(r.N,t*r.H),w.setPipeline(i.qkvBwd),w.dispatchWorkgroups(o),w.setPipeline(i.grnQkvBwd),w.dispatchWorkgroups(c);w.setBindGroup(0,a.bgTrain,[0]),w.setPipeline(i.embBwd),w.dispatchWorkgroups(o),w.setPipeline(i.updateWeights),w.dispatchWorkgroups(v),w.end(),n.queue.submit([C.finish()]),x++}return await n.queue.onSubmittedWorkDone(),{trainMs:performance.now()-b,steps:x}}async _runEvalPass(e,t,{readAux:n=!1}={}){let r=this.device,i=this._layout,a=this._buffers,o=i.A,s=i.evalChunk,c=new Int32Array(t*o),l=new Int32Array(t),u=n?new Int32Array(t*i.N):null,d=this._ringHost,f=performance.now();for(let f=0;f<t;f+=s){let p=Math.min(s,t-f);for(let e=0;e<i.L;e++)this._writeParamsSlot(d,e,{curLayer:e,batchSize:p,batchOffset:f,dsCount:t,evalMode:!0,divHead:610,divAttn:987,divFfn:610,divIn:610,capHead:2,capBody:2,capIn:2,epochSeed:1,coprimeStep:1});r.queue.writeBuffer(a.paramsRingBuf,0,d.subarray(0,i.L*he/4));let m=r.createCommandEncoder(),h=m.beginComputePass();this._encodeForwardPass(h,e,0,p),h.end(),m.copyBufferToBuffer(a.actBuf,i.offPolOut*4,a.readPolBuf,0,p*o*4),m.copyBufferToBuffer(a.actBuf,i.offValOut*4,a.readValBuf,0,p*4),n&&m.copyBufferToBuffer(a.actBuf,i.offAuxOut*4,a.readAuxBuf,0,p*i.N*4),r.queue.submit([m.finish()]);let g=[a.readPolBuf.mapAsync(GPUMapMode.READ),a.readValBuf.mapAsync(GPUMapMode.READ)];n&&g.push(a.readAuxBuf.mapAsync(GPUMapMode.READ)),await Promise.all(g),c.set(new Int32Array(a.readPolBuf.getMappedRange(0,p*o*4)),f*o),l.set(new Int32Array(a.readValBuf.getMappedRange(0,p*4)),f),a.readPolBuf.unmap(),a.readValBuf.unmap(),n&&(u.set(new Int32Array(a.readAuxBuf.getMappedRange(0,p*i.N*4)),f*i.N),a.readAuxBuf.unmap())}return{polLogitsFlat:c,valPreds:l,auxPredsFlat:u,inferMs:performance.now()-f}}async evaluateBatch(e,{readAux:t=!1}={}){if(!e||e.length===0)return{polLogitsFlat:new Int32Array,valPreds:new Int32Array,auxPredsFlat:null,inferMs:0};let n=this.device,r=this._layout,i=this._buffers,a=Ae(e,r.N);return e.length>i.inferCapSamples&&(i.inferDsBuf.destroy(),i.inferCapSamples=e.length,i.inferDsBuf=n.createBuffer({size:Math.max(16,a.data.byteLength+15&-16),usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST}),i.bgInfer=n.createBindGroup({layout:this._pipelines.bgl,entries:[{binding:0,resource:{buffer:i.paramsRingBuf,size:me*4}},{binding:1,resource:{buffer:i.inferDsBuf}},{binding:2,resource:{buffer:i.relBuf}},{binding:3,resource:{buffer:i.wPackedBuf}},{binding:4,resource:{buffer:i.wValBuf}},{binding:5,resource:{buffer:i.remBuf}},{binding:6,resource:{buffer:i.actBuf}},{binding:7,resource:{buffer:i.gradWBuf}}]})),n.queue.writeBuffer(i.inferDsBuf,0,a.data),this._runEvalPass(i.bgInfer,e.length,{readAux:t})}async inferBatch(e,t={}){return this.evaluateBatch(e,t)}async evaluate(e=`val`){let t=e===`train`?this._trainSamples:e===`test`?this._testSamples:this._valSamples,n=e===`train`?this._buffers.bgTrain:e===`test`?this._buffers.bgTest:this._buffers.bgVal;if(!t.length)return{winAcc:0,scoreMaeHalfPts:0,top1Acc:0,top3Acc:0,top5Acc:0,auxAcc:0,inferMs:0};let r=this._layout,{polLogitsFlat:i,valPreds:a,auxPredsFlat:o,inferMs:s}=await this._runEvalPass(n,t.length,{readAux:!!this.config.enableAuxHead}),c=0,l=0,u=0,d=0,f=0,p=0,m=0,h=0;for(let e=0;e<t.length;e++){let n=t[e],s=n.scoreHalfPts??0,g=a[e]/8;if(a[e]>=0==s>=0&&c++,l+=Math.abs(g-s),n.bestMove!==void 0&&n.bestMove!==null&&n.bestMove>=0&&n.bestMove<=r.N){u++;let t=e*r.A,a=[];for(let e=0;e<r.A;e++)ke(n,e)&&a.push({m:e,sc:i[t+e]});a.sort((e,t)=>t.sc-e.sc||e.m-t.m),a[0]?.m===n.bestMove&&d++,a.slice(0,3).some(e=>e.m===n.bestMove)&&f++,a.slice(0,5).some(e=>e.m===n.bestMove)&&p++}if(o&&n.auxTargets&&n.auxTargets.length>=r.N){let t=e*r.N;for(let e=0;e<r.N;e++){let r=n.auxTargets[e]|0;r!==0&&(h++,o[t+e]>=0==r>0&&m++)}}}let g=Math.max(1,t.length),_=Math.max(1,u);return{winAcc:+(c*100/g).toFixed(2),scoreMaeHalfPts:+(l/g).toFixed(2),top1Acc:+(d*100/_).toFixed(2),top3Acc:+(f*100/_).toFixed(2),top5Acc:+(p*100/_).toFixed(2),auxAcc:h>0?+(m*100/h).toFixed(2):0,polLogitsFlat:i,valPreds:a,auxPredsFlat:o,inferMs:s}}async snapshotBestWeights(){let e=this.device,t=this._buffers;(!this._snapPacked||this._snapPacked.size!==t.wPackedBuf.size)&&(this._snapPacked&&this._snapPacked.destroy(),this._snapVal&&this._snapVal.destroy(),this._snapPacked=e.createBuffer({size:t.wPackedBuf.size,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.COPY_SRC}),this._snapVal=e.createBuffer({size:t.wValBuf.size,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.COPY_SRC}));let n=e.createCommandEncoder();n.copyBufferToBuffer(t.wPackedBuf,0,this._snapPacked,0,t.wPackedBuf.size),n.copyBufferToBuffer(t.wValBuf,0,this._snapVal,0,t.wValBuf.size),e.queue.submit([n.finish()]),await e.queue.onSubmittedWorkDone()}async restoreBestWeights(){if(!this._snapPacked||!this._snapVal)return;let e=this.device,t=this._buffers,n=e.createCommandEncoder();n.copyBufferToBuffer(this._snapPacked,0,t.wPackedBuf,0,t.wPackedBuf.size),n.copyBufferToBuffer(this._snapVal,0,t.wValBuf,0,t.wValBuf.size),e.queue.submit([n.finish()]),await e.queue.onSubmittedWorkDone()}async exportCheckpoint(e={}){let t=this.device,n=this._buffers,r=this._layout,i=this.config,a=t.createBuffer({size:n.wPackedBuf.size,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ}),o=t.createBuffer({size:n.wValBuf.size,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ}),s=t.createCommandEncoder();s.copyBufferToBuffer(n.wPackedBuf,0,a,0,n.wPackedBuf.size),s.copyBufferToBuffer(n.wValBuf,0,o,0,n.wValBuf.size),t.queue.submit([s.finish()]),await Promise.all([a.mapAsync(GPUMapMode.READ),o.mapAsync(GPUMapMode.READ)]);let c=new Uint32Array(a.getMappedRange(0,r.totalWeights*16).slice(0)),l=new Int32Array(o.getMappedRange(0,r.totalWeights*4).slice(0));a.unmap(),o.unmap(),a.destroy(),o.destroy();let u=0,d=0,f=Math.max(2,Math.min(16,i.dirtySlots|0));for(let e=0;e<r.totalWeights;e++){let t=l[e];if(t!==0){u++;let e=Math.abs(t);e>d&&(d=e)}}let p=xe(c,l);return{format:fe,version:1,createdAt:new Date().toISOString(),endianness:`little`,checksum:p,architecture:{dModel:r.D,numHeads:r.H,ffnDim:r.F,numLayers:r.L,numNodeFeatures:r.F_in,enableDCA:!!i.enableDCA,enableRelBias:!!i.enableRelBias,enableAuxHead:!!i.enableAuxHead,dirtySlots:f,maxWeightOrd:i.maxWeightOrd|0,actCap:i.actCap|0,attnTau:i.attnTau|0,polMargin:i.polMargin|0,valWeight:i.valWeight|0,auxWeight:i.auxWeight|0,totalWeights:r.totalWeights},weightStats:{totalWeights:r.totalWeights,nonZeroWeights:u,sparsityPct:+((1-u/Math.max(1,r.totalWeights))*100).toFixed(2),maxAbsWeight:d},meta:{...e},weights:{wPackedBase64:Se(new Uint8Array(c.buffer)),wValBase64:Se(new Uint8Array(l.buffer))}}}static decodeCheckpointWeights(e){if(!e||e.format!==`numerak-golden-bidir-tf-v1`)throw Error(`Invalid GoldenBidirectionalTransformer checkpoint format: ${e?.format}`);let t=e.architecture,n=Ce(e.weights.wPackedBase64),r=Ce(e.weights.wValBase64),i=new Uint32Array(n.buffer,n.byteOffset,n.byteLength>>>2).slice(),a=new Int32Array(r.buffer,r.byteOffset,r.byteLength>>>2).slice();if(i.length!==t.totalWeights*4||a.length!==t.totalWeights)throw Error(`Checkpoint weight length mismatch: got ${a.length}, expected ${t.totalWeights}`);let o=t.dirtySlots??8;for(let e=0;e<t.totalWeights;e++){let t=ye(i[e*4],i[e*4+1],i[e*4+2],i[e*4+3],o);if(t!==a[e])throw Error(`Checkpoint Dirty-Dorf integrity mismatch at weight ${e}: ${t} vs ${a[e]}`)}let s=xe(i,a);if(e.checksum&&s!==e.checksum)throw Error(`Checkpoint checksum mismatch: expected ${e.checksum}, computed ${s}`);return{wPacked:i,wVal:a,arch:t,checksum:s}}loadCheckpoint(t,n,r={}){let{wPacked:i,wVal:a,arch:o}=e.decodeCheckpointWeights(t);Object.assign(this.config,{dModel:o.dModel,numHeads:o.numHeads,ffnDim:o.ffnDim,numLayers:o.numLayers,numNodeFeatures:o.numNodeFeatures,enableDCA:o.enableDCA,enableRelBias:o.enableRelBias,enableAuxHead:o.enableAuxHead,dirtySlots:o.dirtySlots,maxWeightOrd:o.maxWeightOrd,actCap:o.actCap,attnTau:o.attnTau,polMargin:o.polMargin,valWeight:o.valWeight,auxWeight:o.auxWeight},r),this._allocAndBindTopology(n,[],[],[],{wPacked:i,wVal:a})}static async fromCheckpoint(t,n,r,i={}){let a=new e(t,i);return await a.initPipelines(),a.loadCheckpoint(n,r,i),a}destroy(){if(this._destroyDynamicBuffers(),this._buffers){for(let e of[`wPackedBuf`,`wValBuf`,`remBuf`,`gradWBuf`,`paramsRingBuf`])this._buffers[e]&&this._buffers[e].destroy();this._buffers=null}this._snapPacked&&=(this._snapPacked.destroy(),null),this._snapVal&&=(this._snapVal.destroy(),null)}},Fe=class{constructor(e,t,n={}){let{wVal:r,arch:i,checksum:a}=Pe.decodeCheckpointWeights(e);this.wVal=r,this.arch={...i},this.checksum=a,this.meta=e.meta||{},this.config={...pe,...i,...n},this.setTopology(t)}setTopology(e){this.N=e.numNodes|0,this.A=this.N+1,this.relIdx=Oe(e);let t=this.arch.dModel,n=this.arch.numHeads,r=t/n|0,i=this.arch.ffnDim,a=this.arch.numLayers,o=this.arch.numNodeFeatures;this.D=t,this.H=n,this.Dh=r,this.F=i,this.L=a,this.F_in=o,this.projShift=ve(t),this.ff2Shift=ve(i),this.qkShift=Math.max(8,ve(r)+6),this.offWEmb=0,this.offBEmb=o*t,this.offLayersW=this.offBEmb+t,this.layerWStride=4*(t*t+t)+n*16+24*t+4*t+i*t+i+t*i+t,this.offHeadsW=this.offLayersW+a*this.layerWStride}async swapTopologyInference(e){this.setTopology(e)}evaluateOne(e,{readAux:t=!1}={}){let n=this.N,r=this.D,i=this.H,a=this.Dh,o=this.F,s=this.L,c=this.F_in,l=this.wVal,u=this.relIdx,d=this.config.actCap|0,f=this.config.attnTau|0,p=!!this.config.enableDCA,m=!!this.config.enableRelBias,h=!!this.config.enableAuxHead,g=e=>e<-d?-d:e>d?d:e,_=Array.from({length:s+1},()=>new Int32Array(n*r)),v=e.featMasks||e.nodeFeats;for(let e=0;e<n;e++){let t=(v?v[e]??0:0)>>>0,n=e*r;for(let e=0;e<r;e++){let i=l[this.offBEmb+e];for(let n=0;n<c;n++)t>>>n&1&&(i+=l[this.offWEmb+n*r+e]);_[0][n+e]=g(i)}}let y=new Int32Array(n*r),b=new Int32Array(n*r),x=new Int32Array(n*r),S=new Int32Array(n*r),C=new Int32Array(n*r),w=new Int32Array(n*r),T=new Int32Array(n*r),E=new Int32Array(n*r),D=new Int32Array(n*r),O=new Int32Array(n*o),k=new Int32Array(a),ee=this.projShift+3,te=this.projShift>6?this.projShift-4:2,A=Math.min(256,d),j=e=>e<-A?-A:e>A?A:e;for(let e=0;e<s;e++){let t=this.offLayersW+e*this.layerWStride,s=t+r*r,c=s+r,h=c+r*r,v=h+r,A=v+r*r,M=A+r,N=M+r*r,P=N+r,F=P+i*16,ne=F+24*r,re=ne+4*r,ie=re+o*r,ae=ie+o,I=ae+r*o;if(!p)y.set(_[e]),b.set(_[e]),x.set(_[e]);else{let t=new Int32Array(e+1),i=new Int32Array(e+1),a=new Int32Array(e+1);for(let o=0;o<n;o++){let n=o*r;for(let o=0;o<=e;o++){let e=0,s=0,c=0,u=_[o];for(let t=0;t<r;t++){let i=u[n+t];i!==0&&(e+=l[ne+0*r+t]*i,s+=l[ne+1*r+t]*i,c+=l[ne+2*r+t]*i)}t[o]=Math.max(0,Math.min(64,e>>ee)),i[o]=Math.max(0,Math.min(64,s>>ee)),a[o]=Math.max(0,Math.min(64,c>>ee))}for(let o=0;o<r;o++){let s=0,c=0,u=0;for(let d=0;d<=e;d++){let e=_[d][n+o];e!==0&&(s+=(l[F+(0+d)*r+o]+t[d])*e,c+=(l[F+(6+d)*r+o]+i[d])*e,u+=(l[F+(12+d)*r+o]+a[d])*e)}y[n+o]=g(s>>6),b[n+o]=g(c>>6),x[n+o]=g(u>>6)}}}for(let e=0;e<n;e++){let n=e*r,i=0,a=0,o=0;for(let e=0;e<r;e++)i+=Math.abs(y[n+e]),a+=Math.abs(b[n+e]),o+=Math.abs(x[n+e]);let u=Math.max(16,i>>this.projShift),d=Math.max(16,a>>this.projShift),f=Math.max(16,o>>this.projShift);for(let e=0;e<r;e++){let i=0,a=0,o=0,p=e*r;for(let e=0;e<r;e++){let r=y[n+e],s=b[n+e],u=x[n+e];r!==0&&(i+=l[t+p+e]*r),s!==0&&(a+=l[c+p+e]*s),u!==0&&(o+=l[v+p+e]*u)}C[n+e]=j(we(i>>te,u)+l[s+e]),w[n+e]=j(we(a>>te,d)+l[h+e]),T[n+e]=j(we(o>>te,f)+l[A+e])}}for(let e=0;e<i;e++){let t=e*a,i=P+e*16;for(let e=0;e<n;e++){let o=e*r+t,s=e*n,c=-2147483647;for(let e=0;e<n;e++){let n=e*r+t,d=0;for(let e=0;e<a;e++)d+=C[o+e]*w[n+e];let f=m?l[i+(u[s+e]&15)]*4:0,p=(d>>this.qkShift)+f;p>c&&(c=p)}let d=0;k.fill(0);for(let e=0;e<n;e++){let n=e*r+t,p=0;for(let e=0;e<a;e++)p+=C[o+e]*w[n+e];let h=m?l[i+(u[s+e]&15)]*4:0,g=(p>>this.qkShift)+h,_=Te(c-g,f);if(_>0){d+=_;let n=e*r+t;for(let e=0;e<a;e++)k[e]+=_*T[n+e]}}let p=Math.max(1,d);for(let e=0;e<a;e++)E[o+e]=g(we(k[e],p))}}for(let t=0;t<n;t++){let n=t*r;for(let t=0;t<r;t++){let i=0,a=M+t*r;for(let e=0;e<r;e++){let t=E[n+e];t!==0&&(i+=l[a+e]*t)}let o=(i>>this.projShift+2)+l[N+t];D[n+t]=g(_[e][n+t]+o)}}if(p){let t=new Int32Array(e+1),i=F+18*r,a=ne+3*r;for(let o=0;o<n;o++){let n=o*r;for(let i=0;i<=e;i++){let e=0,o=_[i];for(let t=0;t<r;t++){let r=o[n+t];r!==0&&(e+=l[a+t]*r)}t[i]=Math.max(0,Math.min(64,e>>ee))}let s=0;for(let a=0;a<r;a++){let o=D[n+a]<<6;for(let s=0;s<=e;s++){let e=_[s][n+a];e!==0&&(o+=(l[i+s*r+a]+t[s])*e)}let c=g(o>>6);S[n+a]=c,s+=c}let c=s>>this.projShift,u=0;for(let e=0;e<r;e++){let t=S[n+e]-c;S[n+e]=t,u+=Math.abs(t)}let d=Math.max(16,u>>this.projShift);for(let e=0;e<r;e++)S[n+e]=g(we(S[n+e]<<6,d))}}else for(let e=0;e<n;e++){let t=e*r,n=0;for(let e=0;e<r;e++){let r=D[t+e];S[t+e]=r,n+=r}let i=n>>this.projShift,a=0;for(let e=0;e<r;e++){let n=S[t+e]-i;S[t+e]=n,a+=Math.abs(n)}let o=Math.max(16,a>>this.projShift);for(let e=0;e<r;e++)S[t+e]=g(we(S[t+e]<<6,o))}let L=Math.min(256,d);for(let t=0;t<n;t++){let n=t*r,i=t*o;for(let e=0;e<o;e++){let t=0,a=re+e*r;for(let e=0;e<r;e++){let r=S[n+e];r!==0&&(t+=l[a+e]*r)}let o=(t>>this.projShift+2)+l[ie+e];O[i+e]=o>0?Math.min(L,o):0}for(let t=0;t<r;t++){let r=0,a=ae+t*o;for(let e=0;e<o;e++){let t=O[i+e];t!==0&&(r+=l[a+e]*t)}let s=(r>>this.ff2Shift+1)+l[I+t];_[e+1][n+t]=g(D[n+t]+s)}}}let M=new Int32Array(n*r),N=this.offHeadsW,P=N+7*r;if(p){let e=new Int32Array(s+1);for(let t=0;t<n;t++){let n=t*r;for(let t=0;t<=s;t++){let i=0,a=_[t];for(let e=0;e<r;e++){let t=a[n+e];t!==0&&(i+=l[P+e]*t)}e[t]=Math.max(0,Math.min(64,i>>ee))}let i=0;for(let t=0;t<r;t++){let a=0;for(let i=0;i<=s;i++){let o=_[i][n+t];o!==0&&(a+=(l[N+i*r+t]+e[i])*o)}let o=g(a>>6);M[n+t]=o,i+=o}let a=i>>this.projShift,o=0;for(let e=0;e<r;e++){let t=M[n+e]-a;M[n+e]=t,o+=Math.abs(t)}let c=Math.max(16,o>>this.projShift);for(let e=0;e<r;e++)M[n+e]=g(we(M[n+e]<<6,c))}}else for(let e=0;e<n;e++){let t=e*r,n=0;for(let e=0;e<r;e++){let r=_[s][t+e];M[t+e]=r,n+=r}let i=n>>this.projShift,a=0;for(let e=0;e<r;e++){let n=M[t+e]-i;M[t+e]=n,a+=Math.abs(n)}let o=Math.max(16,a>>this.projShift);for(let e=0;e<r;e++)M[t+e]=g(we(M[t+e]<<6,o))}let F=new Int32Array(r),ne=new Int32Array(r);for(let e=0;e<r;e++){let t=0,i=-2147483647;for(let a=0;a<n;a++){let n=M[a*r+e];t+=n,n>i&&(i=n)}F[e]=g(we(t<<3,Math.max(1,n))),ne[e]=i}let re=P+r,ie=l[re+r],ae=re+r+1,I=l[ae+r],L=ae+r+1,oe=L+r,se=l[oe+r],ce=oe+r+1,le=l[ce+r],ue=this.projShift>4?this.projShift-2:2,de=this.projShift>4?this.projShift-1:3,fe=this.projShift+1,pe=this.projShift+3,me=new Int32Array(this.A),he=t?new Int32Array(n):null;for(let e=0;e<n;e++){let n=e*r,i=0,a=0;for(let e=0;e<r;e++){let r=M[n+e];r!==0&&(i+=l[re+e]*r,h&&t&&(a+=l[ce+e]*r))}me[e]=(i>>ue)+ie,h&&t&&(he[e]=Math.max(-128,Math.min(128,(a>>de)+le)))}let ge=0;for(let e=0;e<r;e++)ge+=ne[e];let _e=ge>>this.projShift,ve=0,R=0;for(let e=0;e<r;e++){let t=ne[e]-_e;ve+=l[ae+e]*F[e],R+=l[L+e]*F[e]+l[oe+e]*t}return me[n]=(ve>>fe)+I,{polLogits:me,valPred:Math.max(-1024,Math.min(1024,(R>>pe)+se)),auxPreds:he}}async evaluateBatch(e,{readAux:t=!1}={}){let n=performance.now(),r=e.length,i=new Int32Array(r*this.A),a=new Int32Array(r),o=t?new Int32Array(r*this.N):null;for(let n=0;n<r;n++){let r=this.evaluateOne(e[n],{readAux:t});i.set(r.polLogits,n*this.A),a[n]=r.valPred,t&&r.auxPreds&&o.set(r.auxPreds,n*this.N)}return{polLogitsFlat:i,valPreds:a,auxPredsFlat:o,inferMs:performance.now()-n}}async inferBatch(e,t={}){return this.evaluateBatch(e,t)}destroy(){}},Ie=(()=>{let e=[0n,1n];for(let t=2;t<=80;t++)e.push(e[t-1]+e[t-2]);return e})();Ie[2],Ie[25],Ie[50];var Le=`ABCDEFGHJKLMNOPQRST`;function Re(e){return e<=5?1:e<=7?7:e<=9?11:e<=13?13:15}function ze(e,t){let n=t*t;if(e===n||e<0||e>=n)return`PASS`;let r=e/t|0;return`${Le[e%t]||`?`}${t-r}`}function Be(e,t){if(typeof e==`number`)return e>=0&&e<=t*t?e|0:-1;if(typeof e!=`string`)return-1;let n=e.trim().toUpperCase();if(n===`PASS`||n===`TT`||n===``)return t*t;let r=Le.indexOf(n[0]),i=Number.parseInt(n.slice(1),10);return r<0||r>=t||!Number.isFinite(i)||i<1||i>t?-1:(t-i)*t+r}function Ve(e){if(e<=0)return 0;if(e<4)return 1;let t=e,n=t+1>>1;for(;n<t;)t=n,n=t+Math.trunc(e/t)>>1;return t}var He=new Map;function Ue(e){if(He.has(e))return He.get(e);let t=e*e,n=Array.from({length:t},(t,n)=>{let r=n/e|0,i=n%e,a=[];return r>0&&a.push(n-e),r+1<e&&a.push(n+e),i>0&&a.push(n-1),i+1<e&&a.push(n+1),a}),r=Array.from({length:t},(t,n)=>{let r=n/e|0,i=n%e,a=[];return r>0&&i>0&&a.push(n-e-1),r>0&&i+1<e&&a.push(n-e+1),r+1<e&&i>0&&a.push(n+e-1),r+1<e&&i+1<e&&a.push(n+e+1),a}),i=new Uint8Array(t);for(let n=0;n<t;n++){let t=n/e|0,r=n%e;i[n]=Math.min(t,e-1-t,r,e-1-r)}let a=new b((2654435769^e*2654435761)>>>0),o=Array.from({length:t},()=>{let e=()=>BigInt(a.nextU32())<<32n|BigInt(a.nextU32());return[0n,e(),e()]}),s=BigInt(a.nextU32())<<32n|BigInt(a.nextU32()),c=[],l=[];for(let e=0;e<t;e++){for(let t of n[e])c.push([e,t]);for(let t of r[e])l.push([e,t])}let u={N:e,numCells:t,passMove:t,numActions:t+1,orth:n,diag:r,edgeDist:i,zobrist:o,zobristTurn:s,topology:{numNodes:t,edgesType0:c,edgesType1:l}};return He.set(e,u),u}function We(e,t,n){let r=t*t;if(e===r||e<0||e>=r)return e;let i=e/t|0,a=e%t;if(n&4){let e=i;i=a,a=e}return n&1&&(i=t-1-i),n&2&&(a=t-1-a),i*t+a}var Ge=class e{constructor(e=9,t=null){this.N=e,this.geom=Ue(e),this.numCells=e*e,this.passMove=this.numCells,this.komiHalfPts=t===null?Re(e):t,this.cells=new Uint8Array(this.numCells),this.toPlay=1,this.koPoint=-1,this.prevMove=-1,this.consecutivePasses=0,this.plies=0,this.blackCaptures=0,this.whiteCaptures=0,this.hash=this.geom.zobristTurn,this._stamp=1,this._vis=new Int32Array(this.numCells),this._libVis=new Int32Array(this.numCells),this._queue=new Int32Array(this.numCells)}clone(){let t=new e(this.N,this.komiHalfPts);return t.cells.set(this.cells),t.toPlay=this.toPlay,t.koPoint=this.koPoint,t.prevMove=this.prevMove,t.consecutivePasses=this.consecutivePasses,t.plies=this.plies,t.blackCaptures=this.blackCaptures,t.whiteCaptures=this.whiteCaptures,t.hash=this.hash,t}_nextStamp(){return this._stamp++,this._stamp>1879048192&&(this._vis.fill(0),this._libVis.fill(0),this._stamp=1),this._stamp}inspectChain(e){let t=this.cells,n=this.geom.orth,r=t[e],i=this._nextStamp(),a=this._vis,o=this._libVis,s=this._queue,c=0,l=0;s[l++]=e,a[e]=i;let u=0;for(;c<l;){let e=n[s[c++]];for(let n=0;n<e.length;n++){let c=e[n],d=t[c];d===0?o[c]!==i&&(o[c]=i,u++):d===r&&a[c]!==i&&(a[c]=i,s[l++]=c)}}return{color:r,count:l,liberties:u,stones:s.subarray(0,l)}}getChainLibertyList(e,t=4){let n=this.cells,r=this.geom.orth,i=n[e];if(i===0)return[];let a=this._nextStamp(),o=this._vis,s=this._libVis,c=this._queue,l=[],u=0,d=0;for(c[d++]=e,o[e]=a;u<d;){let e=r[c[u++]];for(let r=0;r<e.length;r++){let u=e[r],f=n[u];if(f===0){if(s[u]!==a&&(s[u]=a,l.push(u),l.length>=t))return l}else f===i&&o[u]!==a&&(o[u]=a,c[d++]=u)}}return l}isChainLadderCaptured(e,t=16){let n=this.cells[e];if(n===0)return!0;let r=n===1?2:1,i=this.clone(),a=i.geom.orth,o=t=>{if(i.cells[e]!==n)return!0;let a=i.getChainLibertyList(e,3);if(a.length===0||a.length===1)return!0;if(a.length>=3||t<=0)return!1;for(let o=0;o<2;o++){let c=a[o];i.toPlay=r;let l=i.playMove(c);if(!l)continue;let u=!1;if(i.cells[e]===n?i.inspectChain(c).liberties>=2&&(u=s(t-1)):u=!0,i.undoMove(l),u)return!0}return!1},s=t=>{if(i.cells[e]!==n)return!0;let s=i.getChainLibertyList(e,3);if(s.length===0)return!0;if(s.length>=2||t<=0)return!1;let c=i.inspectChain(e),l=new Set;for(let t=0;t<c.count;t++){let o=a[c.stones[t]];for(let t=0;t<o.length;t++){let a=o[t];if(i.cells[a]===r&&!l.has(a)){l.add(a);let t=i.getChainLibertyList(a,2);if(t.length===1){i.toPlay=n;let r=i.playMove(t[0]);if(r){let t=i.cells[e]===n&&i.getChainLibertyList(e,3).length>=2;if(i.undoMove(r),t)return!1}}}}}let u=s[0];i.toPlay=n;let d=i.playMove(u);if(!d)return!0;let f=!1,p=i.getChainLibertyList(e,3).length;return f=p<=1?!0:p>=3?!1:o(t-1),i.undoMove(d),f};return o(t)}computeAllChainStats(){let e=this.cells;this.geom.orth;let t=this.numCells,n=new Int32Array(t),r=new Int32Array(t),i=new Uint8Array(t);for(let a=0;a<t;a++){if(e[a]===0||i[a])continue;let t=this.inspectChain(a),o=t.liberties,s=t.count;for(let e=0;e<s;e++){let a=t.stones[e];i[a]=1,n[a]=o,r[a]=s}}return{libs:n,sizes:r}}isTrueEye(e,t){let n=this.cells;if(n[e]!==0)return!1;let r=this.geom.orth[e];for(let e=0;e<r.length;e++)if(n[r[e]]!==t)return!1;let i=this.geom.diag[e],a=t===1?2:1,o=0;for(let e=0;e<i.length;e++)n[i[e]]===a&&o++;return i.length<4?o===0:o<=1}playMove(e,t=null){let n=this.toPlay,r=n===1?2:1,i=this.koPoint,a=this.prevMove,o=this.consecutivePasses,s=this.hash;if(e===this.passMove)return this.toPlay=r,this.koPoint=-1,this.prevMove=this.passMove,this.consecutivePasses=o+1,this.plies++,this.hash^=this.geom.zobristTurn,{move:this.passMove,player:n,opp:r,captured:null,prevKo:i,prevMove:a,prevPasses:o,prevHash:s,addedHash:null};if(e<0||e>=this.numCells||this.cells[e]!==0||e===this.koPoint)return null;let c=this.cells,l=this.geom.orth,u=this.geom.zobrist;c[e]=n;let d=s^this.geom.zobristTurn^u[e][n],f=null,p=l[e];for(let e=0;e<p.length;e++){let t=p[e];if(c[t]===r){let e=this.inspectChain(t);if(e.liberties===0){f||=[];for(let t=0;t<e.count;t++){let n=e.stones[t];c[n]=0,d^=u[n][r],f.push(n)}}}}let m=this.inspectChain(e);if(m.liberties===0){if(c[e]=0,f)for(let e=0;e<f.length;e++)c[f[e]]=r;return null}if(t&&t.has(d)){if(c[e]=0,f)for(let e=0;e<f.length;e++)c[f[e]]=r;return null}let h=-1;return f&&f.length===1&&m.count===1&&m.liberties===1&&(h=f[0]),this.toPlay=r,this.koPoint=h,this.prevMove=e,this.consecutivePasses=0,this.plies++,this.hash=d,f&&(n===1?this.blackCaptures+=f.length:this.whiteCaptures+=f.length),t&&t.add(d),{move:e,player:n,opp:r,captured:f,prevKo:i,prevMove:a,prevPasses:o,prevHash:s,addedHash:t?d:null}}undoMove(e,t=null){if(e&&(t&&e.addedHash!==null&&t.delete(e.addedHash),this.toPlay=e.player,this.koPoint=e.prevKo,this.prevMove=e.prevMove,this.consecutivePasses=e.prevPasses,this.plies--,this.hash=e.prevHash,e.move!==this.passMove&&(this.cells[e.move]=0,e.captured))){for(let t=0;t<e.captured.length;t++)this.cells[e.captured[t]]=e.opp;e.player===1?this.blackCaptures-=e.captured.length:this.whiteCaptures-=e.captured.length}}computeTrompTaylorMap(){let e=this.cells,t=this.geom.orth,n=this.numCells,r=new Int8Array(n),i=0,a=0,o=this._nextStamp(),s=this._vis,c=this._queue;for(let l=0;l<n;l++){let n=e[l];if(n===1){i++,r[l]=1;continue}if(n===2){a++,r[l]=-1;continue}if(s[l]===o)continue;let u=0,d=0;c[d++]=l,s[l]=o;let f=!1,p=!1;for(;u<d;){let n=t[c[u++]];for(let t=0;t<n.length;t++){let r=n[t],i=e[r];i===0?s[r]!==o&&(s[r]=o,c[d++]=r):i===1?f=!0:p=!0}}if(f&&!p){i+=d;for(let e=0;e<d;e++)r[c[e]]=1}else if(p&&!f){a+=d;for(let e=0;e<d;e++)r[c[e]]=-1}}return{scoreHalfPts:2*(i-a)-this.komiHalfPts,blackArea:i,whiteArea:a,territory:r}}scoreTrompTaylorHalfPts(){let e=this.cells,t=this.geom.orth,n=this.numCells,r=0,i=0,a=this._nextStamp(),o=this._vis,s=this._queue;for(let c=0;c<n;c++){let n=e[c];if(n===1){r++;continue}if(n===2){i++;continue}if(o[c]===a)continue;let l=0,u=0;s[u++]=c,o[c]=a;let d=!1,f=!1;for(;l<u;){let n=t[s[l++]];for(let t=0;t<n.length;t++){let r=n[t],i=e[r];i===0?o[r]!==a&&(o[r]=a,s[u++]=r):i===1?d=!0:f=!0}}d&&!f?r+=u:f&&!d&&(i+=u)}return 2*(r-i)-this.komiHalfPts}computeBouzyInfluenceMap(e=null){let t=this.cells,n=this.numCells,r=this.geom.orth,i=this.geom.diag,a=this.geom.edgeDist,o=e||this.computeAllChainStats().libs,s=new Int32Array(n),c=new Int32Array(n),l=0,u=0,d=0;for(let e=0;e<n;e++){let n=t[e];if(n===0){d++;continue}let a=o[e],c=n===1?1:-1,f=n===this.toPlay;if(a===1){f||(n===1?u+=2:l+=2,s[e]-=c*8);continue}let p=a===2&&!f?1:2;n===1?l+=p:u+=p;let m=a>=3?5:3,h=a>=3?2:1;s[e]+=c*(a>=3?12:7);let g=r[e];for(let e=0;e<g.length;e++)s[g[e]]+=c*m;let _=i[e];for(let e=0;e<_.length;e++)s[_[e]]+=c*h}for(let e=0;e<n;e++){let n=s[e]*2,i=r[e];for(let e=0;e<i.length;e++){let t=s[i[e]];n+=(t>14?14:t<-14?-14:t)>>1}t[e]===0&&(a[e]===0&&(n>=8?n+=4:n<=-8&&(n-=4)),n>=20?l+=2:n>=10?l+=1:n<=-20?u+=2:n<=-10&&(u+=1)),c[e]=n}return{inf2:c,scoreHalfPts:this.consecutivePasses>=2||d<=this.N*2?this.scoreTrompTaylorHalfPts():l-u-this.komiHalfPts,emptyCount:d}}evaluatePositionHalfPts(){return this.computeBouzyInfluenceMap().scoreHalfPts}getOwnershipMap(){let e=this.numCells,t=new Int8Array(e),{inf2:n,emptyCount:r}=this.computeBouzyInfluenceMap();if(this.consecutivePasses>=2||r<=this.N*2){let n=this.computeTrompTaylorMap();for(let r=0;r<e;r++)t[r]=n.territory[r]*100;return t}for(let r=0;r<e;r++){let e=Math.trunc(n[r]*100/36);t[r]=e>100?100:e<-100?-100:e}return t}scoreTacticalMoves(e=null){let t=this.toPlay,n=t===1?2:1,r=this.cells,i=this.N,a=this.numCells,o=this.geom.orth,s=this.geom.diag,c=this.geom.edgeDist,l=new Int32Array(a+1);l.fill(-1e6);let{libs:u,sizes:d}=this.computeAllChainStats(),f=this.prevMove,p=f>=0&&f<a?f/i|0:-10,m=f>=0&&f<a?f%i:-10,h=[!1,!1,!1,!1];if(i>=9&&this.plies<(i>=19?14:6)){let e=i>=19?6:4,t=[[0,e,0,e],[0,e,i-e,i],[i-e,i,0,e],[i-e,i,i-e,i]];for(let e=0;e<4;e++){let[n,a,o,s]=t[e],c=!0;for(let e=n;e<a&&c;e++)for(let t=o;t<s;t++)if(r[e*i+t]!==0){c=!1;break}h[e]=c}}let g=0;for(let f=0;f<a;f++){if(r[f]!==0||f===this.koPoint||this.isTrueEye(f,t))continue;let a=this.playMove(f,e);if(!a)continue;let _=a.captured?a.captured.length:0,v=this.inspectChain(f),y=v.liberties,b=v.count,x=!1;if(_===0&&y===2){let e=o[f];for(let n=0;n<e.length;n++){let i=e[n];if(r[i]===t&&u[i]===1){x=this.isChainLadderCaptured(f,14);break}}}this.undoMove(a,e);let S=20;_>0&&(S+=260+Math.min(400,_*90));let C=0,w=0,T=0,E=0,D=0,O=o[f];for(let e=0;e<O.length;e++){let n=O[e],i=r[n];i===0?D++:i===t?(T++,u[n]===1&&y>=2&&(C+=d[n])):(E++,u[n]===2&&(w+=d[n]))}if(C>0&&(x?S-=160:S+=200+Math.min(250,C*60)),w>0&&y>=2&&(S+=110+Math.min(180,w*35)),y===1&&_===0?S-=b>=2?220:140:y===2&&T>0&&E>0&&(S+=18),p>=0){let e=f/i|0,t=f%i,n=Math.abs(e-p),r=Math.abs(t-m),a=Math.max(n,r);n+r===1?S+=55:a===1?S+=42:a===2&&(S+=18)}let k=0,ee=0,te=s[f];for(let e=0;e<te.length;e++){let i=r[te[e]];i===t?k++:i===n&&ee++}E>=2&&y>=2&&(S+=32),T===0&&k>=1&&D>=2&&(S+=14),T>=2&&E>=1&&y>=2&&(S+=38);let A=c[f];if(i>=9&&(A===0?S-=E===0&&_===0&&C===0?45:10:A===1?S-=this.plies<i*2&&E===0?12:0:A===2?S+=22:A===3&&(S+=this.plies<i*3?26:12),this.plies<(i>=19?14:6)&&(A===2||A===3))){let e=f/i|0,t=f%i,n=Math.min(e,i-1-e),r=Math.min(t,i-1-t);(i>=19?n===3&&r===3||n===2&&r===3||n===3&&r===2:n===2&&r===2||n===2&&r===3||n===3&&r===2)&&T===0&&E===0&&h[(e*2>=i?2:0)+ +(t*2>=i)]&&(S+=i>=19?92:64)}D===0&&T===0&&_===0&&(S-=180),l[f]=S,S>10&&g++}return l[a]=g===0?50:-60,l}selectTightHeuristicMove(e=null,t=null,n=1){let r=this.scoreTacticalMoves(t),i=this.numCells+1;if(n<=1||!e){let e=this.passMove,t=-2e6;for(let n=0;n<i;n++)r[n]>t&&(t=r[n],e=n);return e}let a=-2e6;for(let e=0;e<i;e++)r[e]>a&&(a=r[e]);let o=[];for(let e=0;e<i;e++)r[e]>=a-20&&r[e]>-5e5&&o.push(e);return o.length===0?this.passMove:o[e.nextMod(o.length)]}renderAscii(){let e=this.N,t=e===19?new Set([3,9,15]):e===13?new Set([3,6,9]):e===9?new Set([2,4,6]):new Set,n=`   `+Array.from({length:e},(e,t)=>Le[t]).join(` `),r=[n];for(let n=0;n<e;n++){let i=String(e-n).padStart(2,` `),a=`${i} `;for(let r=0;r<e;r++){let i=n*e+r,o=this.cells[i];o===1?a+=i===this.prevMove?`X `:`B `:o===2?a+=i===this.prevMove?`O `:`W `:a+=t.has(n)&&t.has(r)?`+ `:`. `}r.push(a+i)}return r.push(n),r.join(`
`)}};function Ke(e,{bestMove:t=null,softMoves:n=null,softWeights:r=null,finalOwnershipBlack:i=null,scoreHalfPts:a=0,valTargetScoreHalfPts:o=null,historySet:s=null,sym:c=0}={}){let l=e.N,u=l*l,d=e.toPlay===2,f=new Ge(l,e.komiHalfPts);for(let t=0;t<u;t++){let n=e.cells[t];d&&(n=n===1?2:+(n===2)),f.cells[We(t,l,c)]=n}f.toPlay=1,f.plies=e.plies,f.koPoint=e.koPoint>=0?We(e.koPoint,l,c):-1,f.prevMove=e.prevMove>=0&&e.prevMove<u?We(e.prevMove,l,c):e.prevMove;let{libs:p}=f.computeAllChainStats(),{inf2:m}=f.computeBouzyInfluenceMap(p),h=f.geom,g=h.orth,_=h.diag,v=h.edgeDist,y=new Uint32Array(u),b=new Uint32Array(12);b[u>>5]=(b[u>>5]|1<<(u&31))>>>0;let x=[!1,!1,!1,!1],S=l>=9&&f.plies<(l>=19?14:6);if(S){let e=l>=19?6:4,t=[[0,e,0,e],[0,e,l-e,l],[l-e,l,0,e],[l-e,l,l-e,l]];for(let e=0;e<4;e++){let[n,r,i,a]=t[e],o=!0;for(let e=n;e<r&&o;e++)for(let t=i;t<a;t++)if(f.cells[e*l+t]!==0){o=!1;break}x[e]=o}}let C=f.prevMove,w=new Uint8Array(u),T=new Uint8Array(u);if(C>=0&&C<u){for(let e of g[C])w[e]=1;for(let e of _[C])T[e]=1}for(let e=0;e<u;e++){let t=0,n=v[e];n===0?t|=32768:n===1?t|=65536:n===2?t|=1<<17:t|=1<<18,e===C&&(t|=1<<19),w[e]&&(t|=1<<20),T[e]&&(t|=1<<21);let r=0,i=0,a=0,o=!1,u=!1,h=!1,E=!1;for(let t of g[e]){let e=f.cells[t];e===1?(r++,p[t]===1?(h=!0,E=!0):p[t]===2&&(E=!0)):e===2?(i++,p[t]===1?o=!0:p[t]===2&&(u=!0)):a++}r>0&&(t|=1<<22),i>0&&(t|=1<<23);let D=m[e];D>=10?t|=1<<28:D<=-10?t|=1<<29:(r>0||i>0||D!==0)&&(t|=1<<30);let O=f.cells[e];if(O===1)t|=1,p[e]===1?t|=8:p[e]===2?t|=16:t|=32;else if(O===2)t|=2,p[e]===1?t|=64:p[e]===2?t|=128:t|=256;else{if(t|=4,f.isTrueEye(e,1)&&(t|=16384),S&&(n===2||n===3)&&r===0&&i===0){let n=e/l|0,r=e%l,i=Math.min(n,l-1-n),a=Math.min(r,l-1-r);(l>=19?i===3&&a===3||i===2&&a===3||i===3&&a===2:i===2&&a===2||i===2&&a===3||i===3&&a===2)&&x[(n*2>=l?2:0)+ +(r*2>=l)]&&(t|=1<<31)}let p=0;for(let t of _[e])f.cells[t]===1&&p++;let m=f.playMove(e,c===0&&!d?s:null);if(m){t|=512,b[e>>5]=(b[e>>5]|1<<(e&31))>>>0;let n=m.captured?m.captured.length:0;(n>0||o)&&(t|=1024);let l=f.inspectChain(e).liberties;h&&l>=2&&(t|=2048),u&&(t|=4096),n===0&&l===1&&(t|=8192),u&&E&&l>=2&&(t|=1<<24),n>=2&&(t|=1<<25),(r===0&&p>=1&&a>=2||r>=2&&i>=1&&l>=2)&&(t|=1<<26),i>=2&&l>=2&&(t|=1<<27),f.undoMove(m,c===0&&!d?s:null)}}y[e]=t>>>0}let E=t==null?4294967295:We(t,l,c),D=null,O=null;Array.isArray(n)&&n.length>0&&Array.isArray(r)&&(D=n.map(e=>We(e,l,c)),O=r.slice(0,D.length));let k=null;if(i&&i.length>=u){k=new Int8Array(u);let e=d?-1:1;for(let t=0;t<u;t++){let n=Math.max(-127,Math.min(127,(i[t]|0)*e));k[We(t,l,c)]=n}}let ee=d?-a:a,te=o===null?a:o,A=d?-te:te,j=Math.max(-512,Math.min(512,Math.trunc(A*(l>=19?8:l>=9?14:28))))|0;return{featMasks:y,legalWords:b,bestMove:E>>>0,softMoves:D,softWeights:O,auxTargets:k,valTarget:j,scoreHalfPts:ee,blackWins:ee>0}}var qe=class{constructor(e=null,t={}){this.gnn=e,this.cPuct=t.cPuct??680,this.batchLeaves=Math.max(1,t.batchLeaves??4),this.tacticalPriorBlend=t.tacticalPriorBlend??1,this.gnnPriorWeight=t.gnnPriorWeight??2,this.gnnValueWeight=t.gnnValueWeight??1,this.rng=new b(t.seed??1597),this._root=null,this._rootHash=null}resetTree(){this._root=null,this._rootHash=null}advanceRoot(e,t=null){if(!this._root||!this._root.children)return this.resetTree(),0;let n=this._root.children.find(t=>t.move===e);return n&&n.node&&n.node.expanded&&!n.node.terminal?(this._root=n.node,this._rootHash=t,this._root.visits):(this.resetTree(),0)}_makeNode(e){return{toPlay:e,expanded:!1,terminal:!1,terminalVal:0,visits:0,valueSum:0,children:null,policyHeatmap:null}}_buildPriors(e,t=null,n=null,r=null){let i=e.scoreTacticalMoves(n),a=e.numCells+1,o=[],s=0,c=64,l=2147483647,u=-2147483648;if(t){let e=0,n=0;for(let r=0;r<a;r++){if(i[r]<=-5e5)continue;let a=t[r];e+=a,n++,a>u&&(u=a),a<l&&(l=a)}n>0&&(s=Math.trunc(e/n),c=Math.max(64,u-s))}let d=Math.max(1,this.gnnPriorWeight|0),f=-2147483648,p=2147483647;for(let n=0;n<a;n++){if(i[n]<=-5e5)continue;let r=0;if(t){let a=Math.trunc((t[n]-s)*256/c),o=n<e.numCells&&i[n]<-80?-220:0,l=n<e.numCells&&i[n]>=350?140:0;r=this.tacticalPriorBlend>0?Math.trunc((a*d+i[n]*2)/(d+2))+o+l:a+o}else r=i[n];r>f&&(f=r),r<p&&(p=r),o.push({move:n,sc:r})}if(r){r.fill(0);let e=Math.max(32,f-p);for(let t=0;t<o.length;t++){let n=o[t],i=Math.max(0,n.sc-p);r[n.move]=Math.trunc(i*1e3/e)}}if(o.length===0)return[{move:e.passMove,prior:1024}];o.sort((e,t)=>t.sc-e.sc||e.move-t.move);let m=e.N>=19?14:e.N>=9?10:8,h=o.slice(0,m),g=h[0].sc,_=new Int32Array(h.length),v=0;for(let e=0;e<h.length;e++){let t=Math.max(0,g-h[e].sc),n=Math.max(4,Math.trunc(1024/(1+(t>>5)+e)));_[e]=n,v+=n}return h.map((e,t)=>({move:e.move,prior:Math.max(1,Math.trunc(_[t]*1024/Math.max(1,v)))}))}_heuristicLeafValue(e){let t=e.evaluatePositionHalfPts(),n=e.toPlay===1?t:-t,r=e.N>=19?56:e.N>=9?32:16;return Math.trunc(n*512/(Math.abs(n)+r))|0}_combineLeafValue(e,t){let n=this._heuristicLeafValue(e);if(!this.gnn||this.gnnValueWeight<=0)return n;let r=Math.max(-512,Math.min(512,t))|0;return Math.trunc((r*this.gnnValueWeight+n*4)/(this.gnnValueWeight+4))}_selectChild(e){let t=Ve(Math.max(1,e.visits)),n=(e.visits>0?Math.trunc(e.valueSum/e.visits):0)-64,r=0,i=-2147483648,a=e.children;for(let e=0;e<a.length;e++){let o=a[e],s=o.node,c=(s.visits>0?-Math.trunc(s.valueSum/s.visits):n)+Math.trunc(this.cPuct*o.prior*t/((1+s.visits)*1024));c>i&&(i=c,r=e)}return a[r]}_extractPV(e,t=6){let n=[e.move],r=e.node;for(let e=1;e<t&&!(!r||!r.children||r.children.length===0);e++){let e=null;for(let t of r.children)(!e||t.node.visits>e.node.visits||t.node.visits===e.node.visits&&t.prior>e.prior)&&(e=t);if(!e||e.node.visits===0)break;n.push(e.move),r=e.node}return n}async search(e,{maxSims:t=48,adaptiveHalt:n=!0,minSimsBeforeHalt:r=16,temperatureTop2:i=!1,historySet:a=null,reuseTree:o=!0,collectAnalysis:s=!1}={}){let c=0,l=0,u=!1,d=0,f=null,p=e.numCells+1;if(o&&this._root&&this._rootHash===e.hash&&this._root.expanded&&this._root.toPlay===e.toPlay&&this._root.children&&this._root.children.length>0)if(a){let t=[];for(let n of this._root.children){if(n.move===e.passMove){t.push(n);continue}let r=e.playMove(n.move,a);r&&(e.undoMove(r,a),t.push(n))}t.length>0&&(this._root.children=t,f=this._root,d=Math.max(0,f.visits-1))}else f=this._root,d=Math.max(0,f.visits-1);if(!f){f=this._makeNode(e.toPlay);let t=null,n=0;if(this.gnn){let r=Ke(e,{historySet:a}),i=await this.gnn.inferBatch([r]);l++,t=i.polLogitsFlat,n=this._combineLeafValue(e,i.valPreds[0])}else n=this._heuristicLeafValue(e);let r=s?new Int32Array(p):null,i=this._buildPriors(e,t,a,r);f.children=i.map(t=>({move:t.move,prior:t.prior,node:this._makeNode(e.toPlay===1?2:1)})),f.policyHeatmap=r,f.expanded=!0,f.visits=1,f.valueSum=n}else if(s&&!f.policyHeatmap){let t=new Int32Array(p),n=null;if(this.gnn){let t=Ke(e,{historySet:a}),r=await this.gnn.inferBatch([t]);l++,n=r.polLogitsFlat}this._buildPriors(e,n,a,t),f.policyHeatmap=t}if(this._root=f,this._rootHash=e.hash,f.children.length<=1){let t=f.children[0],n=Math.trunc(f.valueSum/Math.max(1,f.visits)),r=e.toPlay===1?n:-n;return{bestMove:t.move,rootVal:n,winrateBlackPermille:Math.max(1,Math.min(999,500+Math.trunc(r*490/512))),simsDone:0,reusedVisits:d,gpuBatches:l,haltedEarly:!0,topVisits:Math.max(1,t.node.visits),topCandidates:s?[{move:t.move,coord:ze(t.move,e.N),visits:Math.max(1,t.node.visits),priorPermille:Math.trunc(t.prior*1e3/1024),qVal:n,winratePermille:Math.max(1,Math.min(999,500+Math.trunc(n*490/512))),pvMoves:[t.move],pvCoords:[ze(t.move,e.N)]}]:void 0,policyHeatmap:s?f.policyHeatmap:void 0}}for(;c<t;){let i=Math.min(this.batchLeaves,t-c),a=[];for(let t=0;t<i;t++){let t=e.clone(),n=[f],r=f;for(;r.expanded&&!r.terminal&&r.children&&r.children.length>0;){let e=this._selectChild(r);if(!t.playMove(e.move)){e.prior=0;break}if(r=e.node,n.push(r),t.consecutivePasses>=2||t.plies>=t.numCells+40){r.terminal=!0;let e=t.scoreTrompTaylorHalfPts(),n=t.toPlay===1?e:-e;r.terminalVal=n>0?512:-512;break}}f.visits+=1;for(let e=1;e<n.length;e++)n[e].visits+=1,n[e].valueSum+=256;a.push({simBoard:t,path:n,leaf:r})}let o=[],s=new Map;for(let e=0;e<a.length;e++){let t=a[e].leaf;!t.terminal&&!t.expanded&&!s.has(t)&&(s.set(t,o.length),this.gnn?o.push(Ke(a[e].simBoard)):o.push(null))}let d=null;this.gnn&&o.length>0&&(d=await this.gnn.inferBatch(o),l++);let m=new Map;for(let e=0;e<a.length;e++){let{simBoard:t,path:n,leaf:r}=a[e],i=0;if(r.terminal)i=r.terminalVal;else if(m.has(r))i=m.get(r);else if(r.expanded)i=this._heuristicLeafValue(t);else{let e=s.get(r);if(d&&e!==void 0){let n=d.polLogitsFlat.subarray(e*p,(e+1)*p);i=this._combineLeafValue(t,d.valPreds[e]),r.children=this._buildPriors(t,n).map(e=>({move:e.move,prior:e.prior,node:this._makeNode(t.toPlay===1?2:1)}))}else i=this._heuristicLeafValue(t),r.children=this._buildPriors(t,null).map(e=>({move:e.move,prior:e.prior,node:this._makeNode(t.toPlay===1?2:1)}));r.expanded=!0,m.set(r,i)}let o=i;for(let e=n.length-1;e>=0;e--)n[e].valueSum+=e>0?o-256:o,o=-o}if(c+=i,n&&c>=r){let e=0,n=0;for(let t of f.children){let r=t.node.visits;r>e?(n=e,e=r):r>n&&(n=r)}let r=t-c;if(e>n+r){u=!0;break}}}let m=[...f.children].sort((e,t)=>t.node.visits-e.node.visits||t.prior-e.prior),h=m[0];i&&m.length>=2&&m[1].node.visits*2>=m[0].node.visits&&this.rng.nextMod(3)===0&&(h=m[1]);let g=Math.trunc(f.valueSum/Math.max(1,f.visits)),_=e.toPlay===1?g:-g,v=Math.max(1,Math.min(999,500+Math.trunc(_*490/512))),y;s&&(y=m.slice(0,8).map(t=>{let n=t.node.visits>0?-Math.trunc(t.node.valueSum/t.node.visits):g,r=this._extractPV(t,6);return{move:t.move,coord:ze(t.move,e.N),visits:t.node.visits,priorPermille:Math.trunc(t.prior*1e3/1024),qVal:n,winratePermille:Math.max(1,Math.min(999,500+Math.trunc(n*490/512))),pvMoves:r,pvCoords:r.map(t=>ze(t,e.N))}}));let b=m.slice(0,4).filter(e=>e.node.visits>0).map(e=>({move:e.move,visits:e.node.visits}));return{bestMove:h.move,rootVal:g,winrateBlackPermille:v,simsDone:c,reusedVisits:d,gpuBatches:l,haltedEarly:u,topVisits:h.node.visits,topKVisits:b,topCandidates:y,policyHeatmap:s?f.policyHeatmap:void 0}}},Je={5:4,7:4,9:4,13:5,19:6},Ye={instant_1ply:{id:`instant_1ply`,label:`Instant (Pure GNN 1-Ply)`,mode:`gnn_1ply`,maxSims:0,batchLeaves:1,adaptiveHalt:!0},fast:{id:`fast`,label:`Fast (24-Sim Batched PUCT)`,mode:`mcts`,maxSims:24,batchLeaves:4,adaptiveHalt:!0},standard:{id:`standard`,label:`Standard (48-Sim Batched PUCT)`,mode:`mcts`,maxSims:48,batchLeaves:4,adaptiveHalt:!0},strong:{id:`strong`,label:`Strong (96-Sim Batched PUCT)`,mode:`mcts`,maxSims:96,batchLeaves:4,adaptiveHalt:!0},deep:{id:`deep`,label:`Deep (192-Sim Batched PUCT)`,mode:`mcts`,maxSims:192,batchLeaves:4,adaptiveHalt:!0}};function Xe(e,t){if(e===t*t||e<0||e>=t*t)return``;let n=e/t|0,r=e%t;return String.fromCharCode(97+r)+String.fromCharCode(97+n)}function Ze(e,t){if(!e||e.length<2)return t*t;let n=e.charCodeAt(0)-97,r=e.charCodeAt(1)-97;return n<0||n>=t||r<0||r>=t?t*t:r*t+n}function Qe(e,t){let n=t?.meta?.defaultHopsByBoard||Je;return n[e]===void 0?n[String(e)]===void 0?e>=19?6:e>=13?5:4:n[String(e)]:n[e]}var $e=class e{constructor({checkpoint:e,backend:t,engine:n,boardSize:r=19,komiHalfPts:i=null,difficulty:a=`standard`,numHops:o=null}){this.checkpoint=e,this.backend=t,this.engine=n,this.boardSize=r,this.numHops=o??Qe(r,e),this.difficulty=typeof a==`string`?Ye[a]||Ye.standard:{...Ye.standard,...a};let s=e?.meta?.mctsDefaults||{};this.mcts=new qe(n,{cPuct:s.cPuct??680,batchLeaves:this.difficulty.batchLeaves??s.batchLeaves??4,tacticalPriorBlend:s.tacticalPriorBlend??1,gnnPriorWeight:s.gnnPriorWeight??2,gnnValueWeight:s.gnnValueWeight??1,seed:s.seed??1597}),this.newGame({boardSize:r,komiHalfPts:i})}static async fromCheckpoint(t,{device:n=null,boardSize:r=19,komiHalfPts:i=null,difficulty:a=`standard`,numHops:o=null}={}){let s=t?.format,c=s===fe;if(!t||!c&&s!==`numerak-golden-go-gnn-v1`)throw Error(`GoldenGoSession.fromCheckpoint: invalid checkpoint format (${s})`);let l=Ue(r),u=c?t.architecture?.numLayers??3:o??Qe(r,t),d,f;return c?n?(d=await Pe.fromCheckpoint(n,t,l.topology),f=`webgpu`):(d=new Fe(t,l.topology),f=`cpu-i32`):n?(d=await F.fromCheckpoint(n,t,l.topology,{numHops:u}),f=`webgpu`):(d=de.fromCheckpoint(t,l.topology,{numHops:u}),f=`cpu-i32`),new e({checkpoint:t,backend:f,engine:d,boardSize:r,komiHalfPts:i,difficulty:a,numHops:u})}static async fromURL(t,n={}){let r=await fetch(t);if(!r.ok)throw Error(`Failed to fetch Golden Go checkpoint from ${t}: HTTP ${r.status}`);let i=await r.json();return e.fromCheckpoint(i,n)}async setBoardSize(e,{komiHalfPts:t=null,numHops:n=null}={}){let r=Ue(e),i=this.checkpoint?.format===`numerak-golden-bidir-tf-v1`?this.checkpoint.architecture?.numLayers??3:n??Qe(e,this.checkpoint);return typeof this.engine.swapTopologyInference==`function`?await this.engine.swapTopologyInference(r.topology,{numHops:i}):typeof this.engine.swapTopology==`function`&&this.engine.swapTopology(r.topology,{numHops:i}),this.boardSize=e,this.numHops=i,this.newGame({boardSize:e,komiHalfPts:t})}setDifficulty(e){return typeof e==`string`?this.difficulty=Ye[e]||Ye.standard:this.difficulty={...this.difficulty,...e},this.mcts.batchLeaves=Math.max(1,this.difficulty.batchLeaves??4),this.difficulty}newGame({boardSize:e=this.boardSize,komiHalfPts:t=null}={}){let n=e,r=t===null?Re(n):t;return this.board=new Ge(n,r),this.history=new Set([this.board.hash]),this.moveLog=[],this.lastAnalysis=null,this.mcts.resetTree(),this.getState()}isLegalMove(e){let t=Be(e,this.board.N);if(t<0||t>this.board.passMove)return!1;if(t===this.board.passMove)return!0;let n=this.board.playMove(t,this.history);return n?(this.board.undoMove(n,this.history),!0):!1}playMove(e){let t=Be(e,this.board.N);if(t<0||t>this.board.passMove)return{ok:!1,reason:`invalid_coordinate`};let n=this.board.toPlay,r=this.board.playMove(t,this.history);if(!r)return{ok:!1,reason:`illegal_move_or_ko_or_suicide`};let i={move:t,coord:ze(t,this.board.N),color:n,captured:r.captured?[...r.captured]:[],undo:r};this.moveLog.push(i);let a=this.mcts.advanceRoot(t,this.board.hash);return{ok:!0,move:i.move,coord:i.coord,color:i.color,captured:i.captured,reusedVisits:a,state:this.getState()}}undoMove(){if(this.moveLog.length===0)return{ok:!1,reason:`empty_history`};let e=this.moveLog.pop();return this.board.undoMove(e.undo,this.history),this.mcts.resetTree(),this.lastAnalysis=null,{ok:!0,undoneMove:e.coord,state:this.getState()}}async _runPure1PlyAnalysis(){let e=performance.now(),t=Ke(this.board,{historySet:this.history}),n=await this.engine.inferBatch([t]),r=n.polLogitsFlat,i=this.board.scoreTacticalMoves(this.history),a=this.board.numCells+1,o=new Int32Array(a),s=[],c=-2147483648,l=2147483647;for(let e=0;e<a;e++){if(i[e]<=-5e5)continue;let t=r[e];t>c&&(c=t),t<l&&(l=t),s.push({move:e,sc:t})}let u=Math.max(32,c-l);for(let e of s)o[e.move]=Math.trunc((e.sc-l)*1e3/u);s.sort((e,t)=>t.sc-e.sc||e.move-t.move);let d=s.length>0?s[0].move:this.board.passMove;d===this.board.passMove&&s.length>1&&i[this.board.passMove]<=0&&(d=s[1].move);let f=Math.max(-512,Math.min(512,n.valPreds[0]))|0,p=this.board.toPlay===1?f:-f,m=Math.max(1,Math.min(999,500+Math.trunc(p*490/512)));return{bestMove:d,bestCoord:ze(d,this.board.N),rootVal:f,winrateBlackPermille:m,scoreLeadHalfPts:this.board.evaluatePositionHalfPts(),topCandidates:s.slice(0,8).map(e=>({move:e.move,coord:ze(e.move,this.board.N),visits:1,priorPermille:o[e.move],qVal:f,winratePermille:Math.max(1,Math.min(999,500+Math.trunc(f*490/512))),pvMoves:[e.move],pvCoords:[ze(e.move,this.board.N)]})),policyHeatmap:o,ownershipMap:this.board.getOwnershipMap(),stats:{mode:`gnn_1ply`,simsDone:0,reusedVisits:0,gpuBatches:1,haltedEarly:!0,elapsedMs:+(performance.now()-e).toFixed(2),backend:this.backend,numHops:this.numHops}}}async analyzePosition(e={}){let t={...this.difficulty,...e};if(t.mode===`gnn_1ply`||(t.maxSims??0)<=0){let e=await this._runPure1PlyAnalysis();return this.lastAnalysis=e,e}let n=performance.now(),r=t.maxSims??48,i=await this.mcts.search(this.board,{maxSims:r,adaptiveHalt:t.adaptiveHalt??!0,minSimsBeforeHalt:t.minSimsBeforeHalt??Math.max(12,r>>1),historySet:this.history,reuseTree:t.reuseTree??!0,collectAnalysis:!0}),a={bestMove:i.bestMove,bestCoord:ze(i.bestMove,this.board.N),rootVal:i.rootVal,winrateBlackPermille:i.winrateBlackPermille,scoreLeadHalfPts:this.board.evaluatePositionHalfPts(),topCandidates:i.topCandidates||[],policyHeatmap:i.policyHeatmap,ownershipMap:this.board.getOwnershipMap(),stats:{mode:`mcts`,simsDone:i.simsDone,reusedVisits:i.reusedVisits,gpuBatches:i.gpuBatches,haltedEarly:i.haltedEarly,elapsedMs:+(performance.now()-n).toFixed(2),backend:this.backend,numHops:this.numHops}};return this.lastAnalysis=a,a}async quickAnalyzeCurrentPosition(){let e=performance.now(),t=this.board.N,n=this.board.numCells+1,r=Ke(this.board,{historySet:this.history}),i=await this.engine.inferBatch([r]),a=i.polLogitsFlat,o=new Int32Array(n),s=this.mcts._buildPriors(this.board,a,this.history,o),c=this.mcts._combineLeafValue(this.board,i.valPreds[0]),l=this.board.toPlay===1?c:-c,u=Math.max(1,Math.min(999,500+Math.trunc(l*490/512))),d=[],f=new Set,p=this.mcts._root;if(p&&this.mcts._rootHash===this.board.hash&&p.expanded&&p.children&&p.toPlay===this.board.toPlay){if(p.visits>1){let e=Math.trunc(p.valueSum/p.visits),t=this.board.toPlay===1?e:-e;u=Math.max(1,Math.min(999,500+Math.trunc(t*490/512)))}let e=[...p.children].sort((e,t)=>t.node.visits-e.node.visits||t.prior-e.prior);for(let n of e){if(n.node.visits<=0||f.has(n.move)||n.move!==this.board.passMove&&!this.isLegalMove(n.move))continue;f.add(n.move);let e=-Math.trunc(n.node.valueSum/n.node.visits),r=this.mcts._extractPV(n,6);if(d.push({move:n.move,coord:ze(n.move,t),visits:n.node.visits,priorPermille:Math.trunc(n.prior*1e3/1024),qVal:e,winratePermille:Math.max(1,Math.min(999,500+Math.trunc(e*490/512))),pvMoves:r,pvCoords:r.map(e=>ze(e,t))}),d.length>=8)break}}for(let e of s){if(d.length>=8)break;if(f.has(e.move)||e.move!==this.board.passMove&&!this.isLegalMove(e.move))continue;f.add(e.move);let n=Math.trunc(e.prior*1e3/1024);d.push({move:e.move,coord:ze(e.move,t),visits:0,priorPermille:n,qVal:c,winratePermille:Math.max(1,Math.min(999,500+Math.trunc(c*490/512))),pvMoves:[e.move],pvCoords:[ze(e.move,t)]})}let m=d.length>0?d[0].move:this.board.passMove,h={bestMove:m,bestCoord:ze(m,t),rootVal:c,winrateBlackPermille:u,scoreLeadHalfPts:this.board.evaluatePositionHalfPts(),topCandidates:d,policyHeatmap:o,ownershipMap:this.board.getOwnershipMap(),stats:{mode:`live_preview`,simsDone:0,reusedVisits:p&&this.mcts._rootHash===this.board.hash?Math.max(0,p.visits-1):0,gpuBatches:1,haltedEarly:!0,elapsedMs:+(performance.now()-e).toFixed(2),backend:this.backend,numHops:this.numHops}};return this.lastAnalysis=h,h}async thinkAndPlay(e={}){let t=await this.analyzePosition(e),n=this.playMove(t.bestMove);return n.ok||(n=this.playMove(this.board.passMove)),{playedMove:n.move,coord:n.coord,color:n.color,captured:n.captured,analysis:t,state:n.state}}getLegalMoves(){let e=[];for(let t=0;t<this.board.numCells;t++){if(this.board.cells[t]!==0||t===this.board.koPoint)continue;let n=this.board.playMove(t,this.history);n&&(e.push(t),this.board.undoMove(n,this.history))}return e.push(this.board.passMove),e}getState(){let e=this.board,t=e.computeTrompTaylorMap();return{boardSize:e.N,komiHalfPts:e.komiHalfPts,komi:e.komiHalfPts/2,toPlay:e.toPlay,toPlayName:e.toPlay===1?`BLACK`:`WHITE`,plies:e.plies,koPoint:e.koPoint,koCoord:e.koPoint>=0?ze(e.koPoint,e.N):null,prevMove:e.prevMove,prevMoveCoord:e.prevMove>=0?ze(e.prevMove,e.N):null,blackCaptures:e.blackCaptures,whiteCaptures:e.whiteCaptures,consecutivePasses:e.consecutivePasses,isGameOver:e.consecutivePasses>=2,cells:Array.from(e.cells),moves:this.moveLog.map(e=>e.move),moveCoords:this.moveLog.map(e=>e.coord),trompTaylorScoreHalfPts:t.scoreHalfPts,positionalScoreHalfPts:e.evaluatePositionHalfPts(),ownershipMap:Array.from(e.getOwnershipMap()),trompTaylorTerritory:Array.from(t.territory),backend:this.backend,numHops:this.numHops,difficulty:this.difficulty.id,modelChecksum:this.checkpoint?.checksum||null}}exportSGF({blackName:e=`Black`,whiteName:t=`Numerak Golden GNN`,event:n=`Numerak Pure-Integer Go`}={}){let r=this.board,i=r.scoreTrompTaylorHalfPts(),a=`${i>0?`B`:`W`}+${Math.abs(i/2).toFixed(1)}`;return`${`(;FF[4]GM[1]CA[UTF-8]AP[NumerakGoldenGo:1.0]SZ[${r.N}]KM[${(r.komiHalfPts/2).toFixed(1)}]EV[${n}]PB[${e}]PW[${t}]RE[${a}]`}${this.moveLog.map(e=>`;${e.color===1?`B`:`W`}[${Xe(e.move,r.N)}]`).join(``)})`}async loadSGF(e){let t=e.match(/SZ\[(\d+)\]/),n=e.match(/KM\[([+-]?\d+(?:\.\d+)?)\]/),r=t?Number.parseInt(t[1],10):this.boardSize,i=n?Math.round(Number.parseFloat(n[1])*2):Re(r);r===this.boardSize?this.newGame({boardSize:r,komiHalfPts:i}):await this.setBoardSize(r,{komiHalfPts:i});let a=/;([BW])\[([a-z]{0,2})\]/g,o,s=0;for(;(o=a.exec(e))!==null;){let e=Ze(o[2],r);if(!this.playMove(e).ok)break;s++}return{ok:!0,boardSize:r,movesLoaded:s,state:this.getState()}}destroy(){this.engine?.destroy&&this.engine.destroy()}},et=o((e=>{var t=Symbol.for(`react.transitional.element`);function n(e,n,r){var i=null;if(r!==void 0&&(i=``+r),n.key!==void 0&&(i=``+n.key),`key`in n)for(var a in r={},n)a!==`key`&&(r[a]=n[a]);else r=n;return n=r.ref,{$$typeof:t,type:e,key:i,ref:n===void 0?null:n,props:r}}e.jsx=n,e.jsxs=n})),z=o(((e,t)=>{t.exports=et()}))(),tt=`ABCDEFGHJKLMNOPQRST`,nt=[19,13,9,5],rt=[`${`/examples/go-viz-app/`.replace(/\/?$/,`/`)}models/go/golden_go_gnn_v1.json`,`/models/go/golden_go_gnn_v1.json`,`/__numerak_models__/go/golden_go_gnn_v1.json`,`./models/go/golden_go_gnn_v1.json`];async function it(){if(typeof navigator>`u`||!navigator.gpu)return null;try{let e=await navigator.gpu.requestAdapter({powerPreference:`high-performance`});return e?await e.requestDevice():null}catch{return null}}function at(e){return e===19?[3,9,15]:e===13?[3,6,9]:e===9?[2,4,6]:e===5?[2]:[]}function ot(e,t){return e===0?`Even (Komi ${(t/2).toFixed(1)})`:`${e>0?`B`:`W`}+${Math.abs(e/2).toFixed(1)}`}function st(e,{gameState:t,analysis:n,hoverCell:r,cursorCell:i,hoveredCandidate:a,showHeatmap:o,showCandidates:s,showOwnership:c,showCoords:l,humanTurnColor:u}){if(!e)return;let d=e.getContext(`2d`);if(!d)return;let f=e.getBoundingClientRect(),p=Math.max(240,Math.round(f.width||680)),m=Math.min(window.devicePixelRatio||1,2),h=Math.round(p*m);(e.width!==h||e.height!==h)&&(e.width=h,e.height=h),d.save(),d.scale(m,m);let g=t?t.boardSize:19,_=l?Math.max(24,Math.round(p*.055)):Math.max(16,Math.round(p*.035)),v=p-_*2,y=g>1?v/(g-1):v,b=Math.max(4,y*.455),x=d.createLinearGradient(0,0,p,p);x.addColorStop(0,`#e3ba76`),x.addColorStop(.45,`#d7a85c`),x.addColorStop(1,`#c69346`),d.fillStyle=x,d.fillRect(0,0,p,p),d.strokeStyle=`rgba(110, 68, 22, 0.065)`,d.lineWidth=1;for(let e=4;e<p;e+=7)d.beginPath(),d.moveTo(0,e),d.bezierCurveTo(p*.33,e+Math.sin(e*.04)*2.5,p*.66,e-Math.cos(e*.03)*2.5,p,e),d.stroke();d.strokeStyle=`rgba(46, 30, 12, 0.78)`,d.lineWidth=g>=19?1:1.25;for(let e=0;e<g;e++){let t=Math.round(_+e*y)+.5;d.beginPath(),d.moveTo(_,t),d.lineTo(_+v,t),d.stroke(),d.beginPath(),d.moveTo(t,_),d.lineTo(t,_+v),d.stroke()}d.strokeStyle=`rgba(34, 21, 8, 0.92)`,d.lineWidth=1.8,d.strokeRect(_,_,v,v);let S=at(g);d.fillStyle=`#251708`;let C=Math.max(2.3,y*.1);for(let e of S)for(let t of S)d.beginPath(),d.arc(_+t*y,_+e*y,C,0,Math.PI*2),d.fill();if(l){d.fillStyle=`rgba(42, 26, 10, 0.85)`,d.font=`600 ${Math.max(9,Math.min(12,Math.round(y*.34)))}px -apple-system, BlinkMacSystemFont, sans-serif`,d.textAlign=`center`,d.textBaseline=`middle`;let e=Math.max(12,_*.48);for(let t=0;t<g;t++){let n=_+t*y,r=_+t*y,i=tt[t]||``,a=String(g-t);d.fillText(i,n,_-e),d.fillText(i,n,p-_+e),d.fillText(a,_-e,r),d.fillText(a,p-_+e,r)}}if(!t){d.restore();return}let w=t.cells;if(c&&t.ownershipMap){let e=t.ownershipMap,n=Math.max(6,y*.38);for(let t=0;t<g*g;t++){let r=e[t];if(Math.abs(r)<16)continue;let i=t/g|0,a=_+t%g*y,o=_+i*y,s=Math.min(.76,.24+Math.abs(r)/100*.52);d.fillStyle=r>0?`rgba(15, 23, 42, ${s.toFixed(2)})`:`rgba(255, 255, 255, ${s.toFixed(2)})`,d.fillRect(a-n*.5,o-n*.5,n,n),d.strokeStyle=r>0?`rgba(255, 255, 255, 0.35)`:`rgba(15, 23, 42, 0.45)`,d.lineWidth=1,d.strokeRect(a-n*.5,o-n*.5,n,n)}}if(o&&n?.policyHeatmap&&!a){let e=n.policyHeatmap,t=[];for(let n=0;n<g*g;n++){if(w[n]!==0)continue;let r=e[n]||0;r>0&&t.push({idx:n,v:r})}t.sort((e,t)=>t.v-e.v);let r=g>=19?28:g>=13?22:g>=9?16:9,i=t.slice(0,r);if(i.length>0){let e=i[0].v,t=i[i.length-1].v,n=Math.max(1,e-t);for(let e=i.length-1;e>=0;e--){let{idx:r,v:a}=i[e],o=r/g|0,s=_+r%g*y,c=_+o*y,l=(a-t)/n,u=1-e/Math.max(1,i.length),f=.55*l+.45*u,p=b*(.58+f*.36),m,h;e<3?(m=`rgba(16, 185, 129, ${(.56+f*.28).toFixed(2)})`,h=`rgba(6, 78, 59, 0.92)`):e<10?(m=`rgba(14, 165, 233, ${(.42+f*.28).toFixed(2)})`,h=`rgba(7, 89, 133, 0.85)`):(m=`rgba(99, 102, 241, ${(.26+f*.24).toFixed(2)})`,h=`rgba(55, 48, 163, 0.65)`),d.fillStyle=m,d.beginPath(),d.arc(s,c,p,0,Math.PI*2),d.fill(),d.strokeStyle=h,d.lineWidth=e<3?1.8:1.2,d.stroke()}}}for(let e=0;e<g*g;e++){let n=w[e];if(n===0)continue;let r=e/g|0,i=_+e%g*y,a=_+r*y;if(d.fillStyle=`rgba(0, 0, 0, 0.32)`,d.beginPath(),d.arc(i+b*.12,a+b*.15,b*.98,0,Math.PI*2),d.fill(),n===1){let e=d.createRadialGradient(i-b*.3,a-b*.32,b*.08,i,a,b);e.addColorStop(0,`#4b5563`),e.addColorStop(.35,`#181e28`),e.addColorStop(1,`#05070a`),d.fillStyle=e,d.beginPath(),d.arc(i,a,b,0,Math.PI*2),d.fill(),d.strokeStyle=`rgba(255, 255, 255, 0.12)`,d.lineWidth=.8,d.stroke()}else{let e=d.createRadialGradient(i-b*.3,a-b*.32,b*.08,i,a,b);e.addColorStop(0,`#ffffff`),e.addColorStop(.68,`#eceff4`),e.addColorStop(1,`#c3cad4`),d.fillStyle=e,d.beginPath(),d.arc(i,a,b,0,Math.PI*2),d.fill(),d.strokeStyle=`rgba(30, 41, 59, 0.35)`,d.lineWidth=.9,d.stroke()}e===t.prevMove&&(d.strokeStyle=n===1?`#f5c451`:`#0f172a`,d.lineWidth=Math.max(1.8,b*.16),d.beginPath(),d.arc(i,a,b*.45,0,Math.PI*2),d.stroke())}if(t.koPoint>=0&&t.koPoint<g*g){let e=t.koPoint/g|0,n=_+t.koPoint%g*y,r=_+e*y,i=b*.65;d.strokeStyle=`#dc2626`,d.lineWidth=2,d.strokeRect(n-i*.5,r-i*.5,i,i)}if(a&&Array.isArray(a.pvMoves)){let e=t.toPlay,n=new Set;a.pvMoves.forEach((t,r)=>{if(t<0||t>=g*g||n.has(t))return;n.add(t);let i=t/g|0,a=_+t%g*y,o=_+i*y,s=r%2==0?e===1:e===2;d.fillStyle=s?`rgba(15, 23, 42, 0.84)`:`rgba(248, 250, 252, 0.9)`,d.beginPath(),d.arc(a,o,b*.86,0,Math.PI*2),d.fill(),d.strokeStyle=r===0?`#f5c451`:`#56d4dd`,d.lineWidth=r===0?2.4:1.5,d.stroke(),d.fillStyle=s?`#f8fafc`:`#0f172a`,d.font=`700 ${Math.max(9,Math.round(b*.95))}px -apple-system, sans-serif`,d.textAlign=`center`,d.textBaseline=`middle`,d.fillText(String(r+1),a,o+.5)})}else s&&n?.topCandidates?.length>0&&n.topCandidates.slice(0,5).forEach((e,t)=>{let n=e.move;if(n<0||n>=g*g||w[n]!==0)return;let r=n/g|0,i=_+n%g*y,a=_+r*y;d.fillStyle=t===0?`rgba(34, 197, 94, 0.88)`:`rgba(16, 23, 35, 0.78)`,d.beginPath(),d.arc(i,a,b*.58,0,Math.PI*2),d.fill(),d.strokeStyle=t===0?`#fef08a`:`#56d4dd`,d.lineWidth=t===0?2:1.3,d.stroke(),d.fillStyle=t===0?`#052e16`:`#e6edf3`,d.font=`700 ${Math.max(8,Math.round(b*.65))}px -apple-system, sans-serif`,d.textAlign=`center`,d.textBaseline=`middle`,d.fillText(String(t+1),i,a+.5)});let T=r===null?i:r;if(T!==null&&T>=0&&T<g*g&&w[T]===0&&!t.isGameOver){let e=T/g|0,n=_+T%g*y,r=_+e*y;d.fillStyle=(u||t.toPlay)===1?`rgba(15, 23, 42, 0.45)`:`rgba(255, 255, 255, 0.55)`,d.beginPath(),d.arc(n,r,b*.92,0,Math.PI*2),d.fill(),d.strokeStyle=i===T?`#f5c451`:`rgba(255, 255, 255, 0.55)`,d.lineWidth=i===T?2.2:1.2,d.stroke()}d.restore()}function ct(){let e=(0,_.useRef)(null),t=(0,_.useRef)(null),n=(0,_.useRef)(null),r=(0,_.useRef)(null),i=(0,_.useRef)(0),a=(0,_.useRef)(!1),[o,s]=(0,_.useState)(!1),[c,l]=(0,_.useState)(!0),[u,d]=(0,_.useState)(``),[f,p]=(0,_.useState)(null),[m,h]=(0,_.useState)(`Detecting...`),[g,v]=(0,_.useState)(!1),[y,b]=(0,_.useState)(19),[x,S]=(0,_.useState)(`black`),[C,w]=(0,_.useState)(`standard`),[T,E]=(0,_.useState)(`auto`),[D,O]=(0,_.useState)(null),[k,ee]=(0,_.useState)(null),[te,A]=(0,_.useState)(null),[j,M]=(0,_.useState)(!1),[N,P]=(0,_.useState)(!1),[F,ne]=(0,_.useState)(`Detecting WebGPU and loading bundled Golden Go checkpoint...`),[re,ie]=(0,_.useState)(!1),[ae,I]=(0,_.useState)(!1),[L,oe]=(0,_.useState)(!1),[se,ce]=(0,_.useState)(!1),[le,ue]=(0,_.useState)(!1),[de,fe]=(0,_.useState)(null),[pe,me]=(0,_.useState)(null),[he,ge]=(0,_.useState)(null),[_e,ve]=(0,_.useState)(!1),R=(0,_.useCallback)((e,t=!1)=>{ne(e),ie(t)},[]),ye=(0,_.useCallback)(()=>{a.current=!1,P(!1)},[]),be=(0,_.useCallback)((e,t)=>{if(!e||e.isGameOver||t===`both`)return!1;let n=t===`black`?2:1;return e.toPlay===n},[]),xe=(0,_.useCallback)(async t=>{let n=e.current;if(n){if(n.getState().isGameOver){ee(e=>e?{...e,topCandidates:[],policyHeatmap:null}:null);return}try{let e=await n.quickAnalyzeCurrentPosition();if(i.current!==t)return;ee(e)}catch{}}},[]),Se=(0,_.useCallback)(async t=>{if(!e.current){ye();return}M(!0),ge(null);try{for(;a.current&&i.current===t&&e.current;){let n=e.current.getState(),r=Math.min(420,n.boardSize*n.boardSize+60);if(n.isGameOver||n.plies>=r){let e=ot(n.trompTaylorScoreHalfPts,n.komiHalfPts);R(n.isGameOver?`Autoplay complete (double pass). Exact Tromp-Taylor result: ${e}.`:`Autoplay reached ${n.plies}-ply cap. Exact Tromp-Taylor score: ${e}.`);break}let o=n.toPlayName===`BLACK`?`Black`:`White`;if(R(`Autoplay: ${o} pondering ply ${n.plies+1} (${e.current.difficulty.label}, ${e.current.numHops} hops on ${e.current.backend})...`),await new Promise(e=>requestAnimationFrame(()=>setTimeout(e,45))),!a.current||i.current!==t||!e.current)break;let s=await e.current.thinkAndPlay();if(i.current!==t)break;O(s.state),A(s.analysis.stats);let c=s.captured.length>0?` (captured ${s.captured.length})`:``,l=s.analysis.stats;if(R(`Autoplay ${o} played ${s.coord}${c} in ${l.elapsedMs} ms (${l.simsDone} sims, ${l.reusedVisits} reused, ${l.backend}).`),s.state.isGameOver){R(`Autoplay finished by double pass. Exact Tromp-Taylor result: ${ot(s.state.trompTaylorScoreHalfPts,s.state.komiHalfPts)}.`),ee(e=>e?{...e,topCandidates:[],policyHeatmap:null}:null);break}await xe(t)}}catch(e){i.current===t&&R(`Autoplay error: ${e?.message||String(e)}`,!0)}finally{i.current===t&&(ye(),M(!1))}},[xe,R,ye]),Ce=(0,_.useCallback)(async t=>{let n=e.current;if(!n||(M(!0),ge(null),R(`Numerak Go Engine is pondering (${n.difficulty.label}, ${n.numHops} ${n.checkpoint?.format===`numerak-golden-bidir-tf-v1`?`layers`:`hops`} on ${n.backend})...`),await new Promise(e=>requestAnimationFrame(()=>setTimeout(e,0))),i.current!==t||!e.current))return;let r=!1;try{let e=await n.thinkAndPlay();if(i.current!==t)return;O(e.state),A(e.analysis.stats);let o=e.captured.length>0?` (captured ${e.captured.length})`:``,s=e.analysis.stats;if(R(`AI played ${e.coord}${o} in ${s.elapsedMs} ms (${s.simsDone} sims, ${s.reusedVisits} reused, ${s.backend}).`),await xe(t),i.current!==t)return;a.current&&!e.state.isGameOver?r=!0:e.state.isGameOver&&ye()}catch(e){i.current===t&&(ye(),R(`AI search error: ${e?.message||String(e)}`,!0))}finally{i.current===t&&!r&&M(!1)}r&&i.current===t&&await Se(t)},[xe,Se,R,ye]),we=(0,_.useCallback)(async(r,a,o={})=>{ye(),i.current+=1;let c=i.current;M(!1),ge(null),me(null);let u=o.boardSize??y,f=o.difficulty??C,m=o.backendPref??T,g=o.humanColor??x;try{let o=t.current;m===`auto`&&!o&&(o=await it(),t.current=o,v(!!o));let _=m===`cpu`?null:o;e.current&&=(e.current.destroy(),null);let y=await $e.fromCheckpoint(r,{device:_,boardSize:u,difficulty:f});if(i.current!==c){y.destroy();return}n.current=r,e.current=y;let b=y.getState(),x=r.format===`numerak-golden-bidir-tf-v1`;s(!0),l(!1),d(a),h(y.backend===`webgpu`?`WebGPU Compute (i32)`:`Pure-Integer CPU (i32)`),p({generation:r.meta?.generation??1,checksum:r.checksum||`n/a`,totalWeights:r.weightStats?.totalWeights??r.architecture?.totalWeights??0,sparsityPct:r.weightStats?.sparsityPct??0,numFeatures:r.architecture?.numNodeFeatures??32,weightTied:!!r.architecture?.weightTied,archTag:x?`Bidir DCA TF`:`Golden GNN`,displayName:r.meta?.displayName||(x?`Numerak Bidirectional DCA Transformer`:`Numerak Golden GNN`)}),O(b),A(null),R(`Loaded ${x?`Bidir DCA TF`:`Golden GNN`} Gen ${r.meta?.generation??1} [${r.checksum}] from ${a} (${y.numHops} ${x?`layers`:`hops`}, ${y.backend}).`),be(b,g)?Ce(c):xe(c)}catch(e){l(!1),R(`Failed to load weights file: ${e?.message||String(e)}`,!0)}},[y,C,T,x,be,xe,R,ye,Ce]),Te=(0,_.useCallback)(async({silentIfMissing:e=!1}={})=>{for(let e of rt)try{let t=await fetch(e,{cache:`no-cache`});if(!t.ok)continue;return await we(await t.json(),e.split(`/`).pop()),!0}catch{}return l(!1),e?R(`Ready. Drop or select models/go/golden_go_gnn_v1.json to start playing.`):R(`Bundled checkpoint not reachable at default URL. Use Load Weights (.json) to pick models/go/golden_go_gnn_v1.json.`,!0),!1},[we,R]);(0,_.useEffect)(()=>{let n=!0;return(async()=>{let e=await it();n&&(t.current=e,v(!!e),h(e?`WebGPU Available`:`Pure-Integer CPU (i32)`),await Te({silentIfMissing:!0}))})(),()=>{n=!1,a.current=!1,i.current+=1,e.current&&=(e.current.destroy(),null)}},[]),(0,_.useEffect)(()=>{let e=x===`black`?1:x===`white`?2:null;st(r.current,{gameState:D,analysis:k,hoverCell:de,cursorCell:pe,hoveredCandidate:he,showHeatmap:ae,showCandidates:L,showOwnership:se,showCoords:le,humanTurnColor:e})},[D,k,de,pe,he,ae,L,se,le,x]),(0,_.useEffect)(()=>{let e=r.current;if(!e||typeof ResizeObserver>`u`)return;let t=new ResizeObserver(()=>{st(e,{gameState:D,analysis:k,hoverCell:de,cursorCell:pe,hoveredCandidate:he,showHeatmap:ae,showCandidates:L,showOwnership:se,showCoords:le,humanTurnColor:x===`black`?1:x===`white`?2:null})});return t.observe(e),()=>t.disconnect()},[D,k,de,pe,he,ae,L,se,le,x]);let Ee=(0,_.useCallback)(async e=>{if(e){R(`Reading ${e.name}...`);try{let t=await e.text();await we(JSON.parse(t),e.name)}catch(t){R(`Invalid checkpoint JSON (${e.name}): ${t?.message||String(t)}`,!0)}}},[we,R]),De=(0,_.useCallback)(async t=>{let n=e.current;if(!n||j||a.current)return;let r=n.getState();if(r.isGameOver||be(r,x))return;let o=n.playMove(t);if(!o.ok){R(`Illegal move at ${ze(t,r.boardSize)} (${o.reason}).`,!0);return}i.current+=1;let s=i.current;O(o.state),ge(null);let c=o.captured.length>0?` (captured ${o.captured.length})`:``;if(R(`Played ${o.coord}${c}.`),o.state.isGameOver){R(`Game finished by double pass. Exact Tromp-Taylor result: ${ot(o.state.trompTaylorScoreHalfPts,o.state.komiHalfPts)}.`),ee(e=>e?{...e,topCandidates:[],policyHeatmap:null}:null);return}be(o.state,x)?await Ce(s):await xe(s)},[j,x,be,xe,R,Ce]),Oe=(0,_.useCallback)(async t=>{b(t);let n=e.current;if(!n)return;ye(),i.current+=1;let r=i.current;M(!1),ge(null),me(null),fe(null);let a=await n.setBoardSize(t);O(a),A(null),R(`Hot-swapped same Dirty Dorf weights to ${t}x${t} (${n.numHops} pondering hops, Komi ${(a.komiHalfPts/2).toFixed(1)}).`),be(a,x)?Ce(r):xe(r)},[x,be,xe,R,ye,Ce]),ke=(0,_.useCallback)(t=>{if(w(t),e.current){e.current.setDifficulty(t);let n=Ye[t];R(`AI strength set to ${n?n.label:t}.`)}},[R]),Ae=(0,_.useCallback)(async e=>{E(e),n.current&&await we(n.current,u||`loaded-checkpoint`,{backendPref:e})},[u,we]),je=(0,_.useCallback)(t=>{S(t);let n=e.current;if(!n)return;let r=n.getState();!j&&!a.current&&be(r,t)&&(i.current+=1,Ce(i.current))},[j,be,Ce]),Me=(0,_.useCallback)(()=>{let t=e.current;if(!t)return;ye(),i.current+=1;let n=i.current;M(!1),ge(null),me(null);let r=t.newGame({boardSize:y});O(r),A(null),R(`Started fresh ${y}x${y} game (Komi ${(r.komiHalfPts/2).toFixed(1)}).`),be(r,x)?Ce(n):xe(n)},[y,x,be,xe,R,ye,Ce]),Ne=(0,_.useCallback)(()=>{let t=e.current;if(!t)return;ye(),i.current+=1;let n=i.current;M(!1),ge(null);let r=t.undoMove();if(!r.ok){R(`No moves to undo.`);return}let a=r.state;if(x!==`both`&&be(a,x)&&a.plies>0){let e=t.undoMove();e.ok&&(a=e.state)}O(a),R(`Rewound to ply ${a.plies}.`),xe(n)},[x,be,xe,R,ye]),Pe=(0,_.useCallback)(async()=>{let t=e.current;if(!t||j||a.current)return;i.current+=1;let n=i.current;if(M(!0),R(`Analyzing position with ${t.difficulty.label} (${t.numHops} hops, ${t.backend})...`),await new Promise(e=>requestAnimationFrame(()=>setTimeout(e,0))),i.current===n)try{let e=await t.analyzePosition();if(i.current!==n)return;ee(e),A(e.stats);let r=e.stats;R(`Analysis complete in ${r.elapsedMs} ms: best ${e.bestCoord} (Black winrate ${(e.winrateBlackPermille/10).toFixed(1)}%, ${r.simsDone} sims).`)}catch(e){i.current===n&&R(`Analysis error: ${e?.message||String(e)}`,!0)}finally{i.current===n&&M(!1)}},[j,R]),Fe=(0,_.useCallback)(()=>{!e.current||j||a.current||D?.isGameOver||(i.current+=1,Ce(i.current))},[j,D,Ce]),Ie=(0,_.useCallback)(()=>{let t=e.current;if(t){if(a.current){ye(),i.current+=1;let e=i.current;M(!1);let n=t.getState();R(`Autoplay stopped at ply ${n.plies} (${n.toPlayName===`BLACK`?`Black`:`White`} to move).`),xe(e);return}t.getState().isGameOver||(a.current=!0,P(!0),j||(i.current+=1,Se(i.current)))}},[xe,Se,R,ye,j]),Le=(0,_.useCallback)(()=>{let t=e.current;if(!t)return;let n=x===`black`?`Human`:`Numerak Gen ${f?.generation??1}`,r=x===`white`?`Human`:`Numerak Gen ${f?.generation??1}`,i=t.exportSGF({blackName:n,whiteName:r}),a=new Blob([i],{type:`application/x-go-sgf;charset=utf-8`}),o=URL.createObjectURL(a),s=document.createElement(`a`);s.href=o,s.download=`numerak_go_${y}x${y}_ply${D?.plies??0}.sgf`,s.click(),URL.revokeObjectURL(o),R(`Exported current game as SGF.`)},[x,f,y,D,R]),Re=(0,_.useCallback)(async t=>{let n=e.current;if(!t||!n)return;ye(),i.current+=1;let r=i.current;M(!1);try{let e=await t.text(),i=await n.loadSGF(e);b(i.boardSize),O(i.state),R(`Loaded ${i.movesLoaded} moves on ${i.boardSize}x${i.boardSize} from ${t.name}.`),xe(r)}catch(e){R(`Failed to load SGF: ${e?.message||String(e)}`,!0)}},[xe,R,ye]),Be=(0,_.useCallback)(e=>{let t=r.current;if(!t||!D)return null;let n=t.getBoundingClientRect(),i=n.width,a=D.boardSize,o=le?Math.max(24,Math.round(i*.055)):Math.max(16,Math.round(i*.035)),s=i-o*2,c=a>1?s/(a-1):s,l=e.clientX-n.left,u=e.clientY-n.top,d=c*.48;if(l<o-d||l>o+s+d||u<o-d||u>o+s+d)return null;let f=Math.max(0,Math.min(a-1,Math.round((l-o)/c)));return Math.max(0,Math.min(a-1,Math.round((u-o)/c)))*a+f},[D,le]),Ve=(0,_.useCallback)(e=>{if(!o||j||N)return;let t=Be(e);t!==null&&De(t)},[o,j,N,Be,De]),He=(0,_.useCallback)(e=>{if(!D||!o)return;let t=D.boardSize,n=pe===null?Math.floor(t*t/2):pe,r=n/t|0,i=n%t;e.key===`ArrowUp`?(e.preventDefault(),r=Math.max(0,r-1),me(r*t+i)):e.key===`ArrowDown`?(e.preventDefault(),r=Math.min(t-1,r+1),me(r*t+i)):e.key===`ArrowLeft`?(e.preventDefault(),i=Math.max(0,i-1),me(r*t+i)):e.key===`ArrowRight`?(e.preventDefault(),i=Math.min(t-1,i+1),me(r*t+i)):(e.key===`Enter`||e.key===` `)&&(e.preventDefault(),De(n))},[D,o,pe,De]),Ue=(0,_.useCallback)(e=>{e.preventDefault(),ve(!1);let t=e.dataTransfer?.files?.[0];t&&(t.name.toLowerCase().endsWith(`.sgf`)?Re(t):Ee(t))},[Re,Ee]),We=k?+(k.winrateBlackPermille/10).toFixed(1):50,Ge=+(100-We).toFixed(1),Ke=D?ot(D.isGameOver?D.trompTaylorScoreHalfPts:D.positionalScoreHalfPts,D.komiHalfPts):`Even`,qe=o?D?.isGameOver?`Game Over (${ot(D.trompTaylorScoreHalfPts,D.komiHalfPts)})`:N?`Autoplay: ${D?.toPlayName===`BLACK`?`Black`:`White`} AI playing...`:j?`${D?.toPlayName===`BLACK`?`Black`:`White`} AI pondering...`:`${D?.toPlayName===`BLACK`?`Black`:`White`} to move`:c?`Loading bundled Golden Go weights...`:`Load a weights file to begin playing`,Je=te||k?.stats||null,Xe=D?.toPlayName===`WHITE`?`White`:`Black`;return(0,z.jsxs)(`div`,{className:`go-shell`,onDragEnter:e=>{e.preventDefault(),ve(!0)},onDragOver:e=>{e.preventDefault(),ve(!0)},onDragLeave:e=>{e.currentTarget===e.target&&ve(!1)},onDrop:Ue,children:[_e&&(0,z.jsx)(`div`,{className:`go-drop-overlay`,"aria-hidden":`true`,children:(0,z.jsxs)(`div`,{className:`go-drop-card`,children:[(0,z.jsx)(`p`,{className:`go-drop-title`,children:`Drop Golden Go Weights (.json) or Game (.sgf)`}),(0,z.jsx)(`p`,{className:`go-drop-sub`,children:`Accepts golden_go_gnn_v1.json and any models/go/history/gen_*.json checkpoint`})]})}),(0,z.jsxs)(`header`,{className:`go-topbar`,children:[(0,z.jsxs)(`div`,{className:`go-brand`,children:[(0,z.jsxs)(`div`,{className:`go-brand-mark`,"aria-hidden":`true`,children:[(0,z.jsx)(`span`,{className:`go-stone-dot is-black`}),(0,z.jsx)(`span`,{className:`go-stone-dot is-white`})]}),(0,z.jsxs)(`div`,{children:[(0,z.jsx)(`h1`,{className:`go-title`,children:`Numerak Golden Go Studio`}),(0,z.jsx)(`p`,{className:`go-subtitle`,children:`100% Pure-Integer Multi-Scale Golden GNN & Batched PUCT MCTS (5x5 to 19x19)`})]})]}),(0,z.jsxs)(`div`,{className:`go-topbar-actions`,children:[(0,z.jsx)(`span`,{className:`go-pill ${o?`is-ready`:`is-warn`}`,role:`status`,children:o?`Gen ${f?.generation??1} · ${f?.checksum}`:c?`Loading Default Weights...`:`No Weights Loaded`}),(0,z.jsx)(`span`,{className:`go-pill ${m.includes(`WebGPU`)?`is-gpu`:`is-gold`}`,children:m}),(0,z.jsx)(`label`,{className:`go-btn is-primary`,htmlFor:`go-weights-file-input`,children:`Load Weights (.json)`}),(0,z.jsx)(`input`,{id:`go-weights-file-input`,className:`go-visually-hidden`,type:`file`,accept:`.json,application/json`,onChange:e=>{let t=e.target.files?.[0];e.target.value=``,Ee(t)}}),(0,z.jsx)(`button`,{type:`button`,className:`go-btn`,onClick:()=>void Te({silentIfMissing:!1}),children:`Load Repo Gen`})]})]}),(0,z.jsxs)(`div`,{className:`go-workspace`,children:[(0,z.jsxs)(`main`,{className:`go-stage`,children:[(0,z.jsxs)(`section`,{className:`go-board-bar`,"aria-label":`Turn status and board overlays`,children:[(0,z.jsxs)(`div`,{className:`go-turn-readout`,role:`status`,"aria-live":`polite`,children:[(0,z.jsx)(`span`,{className:`go-stone-dot ${D?.toPlay===2?`is-white`:`is-black`}`,"aria-hidden":`true`}),(0,z.jsx)(`span`,{children:qe}),(j||N)&&(0,z.jsx)(`span`,{className:`go-thinking-pulse`,"aria-hidden":`true`})]}),(0,z.jsxs)(`div`,{className:`go-toggles`,role:`group`,"aria-label":`Goban overlays`,children:[(0,z.jsxs)(`label`,{className:`go-toggle-chip`,children:[(0,z.jsx)(`input`,{type:`checkbox`,checked:ae,onChange:e=>I(e.target.checked)}),(0,z.jsx)(`span`,{children:`Heatmap`})]}),(0,z.jsxs)(`label`,{className:`go-toggle-chip`,children:[(0,z.jsx)(`input`,{type:`checkbox`,checked:L,onChange:e=>oe(e.target.checked)}),(0,z.jsx)(`span`,{children:`Top Moves`})]}),(0,z.jsxs)(`label`,{className:`go-toggle-chip`,children:[(0,z.jsx)(`input`,{type:`checkbox`,checked:se,onChange:e=>ce(e.target.checked)}),(0,z.jsx)(`span`,{children:`Territory`})]}),(0,z.jsxs)(`label`,{className:`go-toggle-chip`,children:[(0,z.jsx)(`input`,{type:`checkbox`,checked:le,onChange:e=>ue(e.target.checked)}),(0,z.jsx)(`span`,{children:`Coords`})]})]})]}),(0,z.jsxs)(`div`,{className:`go-goban-wrap`,children:[(0,z.jsx)(`canvas`,{ref:r,className:`go-goban-canvas ${j||N?`is-busy`:``}`,tabIndex:0,role:`application`,"aria-label":`Interactive Go board. Click an intersection or use arrow keys and Enter to place a stone.`,onMouseMove:e=>{pe!==null&&me(null);let t=Be(e);fe(e=>e===t?e:t)},onMouseLeave:()=>fe(null),onBlur:()=>me(null),onClick:Ve,onKeyDown:He}),!o&&!c&&(0,z.jsxs)(`div`,{className:`go-empty-overlay`,children:[(0,z.jsx)(`h2`,{children:`Load Golden GNN Weights to Play`}),(0,z.jsxs)(`p`,{children:[`Drop or choose `,(0,z.jsx)(`code`,{children:`models/go/golden_go_gnn_v1.json`}),` (or any archived generation from`,(0,z.jsx)(`code`,{children:`models/go/history/`}),`) to play live against the pure-integer neural engine on WebGPU or CPU.`]}),(0,z.jsxs)(`div`,{className:`go-empty-actions`,children:[(0,z.jsx)(`label`,{className:`go-btn is-primary`,htmlFor:`go-weights-file-input`,children:`Choose Weights (.json)`}),(0,z.jsx)(`button`,{type:`button`,className:`go-btn is-emerald`,onClick:()=>void Te({silentIfMissing:!1}),children:`Load Bundled Checkpoint`})]})]})]}),(0,z.jsxs)(`section`,{className:`go-action-bar`,"aria-label":`Game actions`,children:[(0,z.jsx)(`button`,{type:`button`,className:`go-btn`,disabled:!o||j||N||D?.isGameOver,onClick:()=>void De(y*y),children:`Pass`}),(0,z.jsx)(`button`,{type:`button`,className:`go-btn`,disabled:!o||!D?.plies,onClick:Ne,children:`Undo`}),(0,z.jsx)(`button`,{type:`button`,className:`go-btn`,disabled:!o||j||N||D?.isGameOver,onClick:()=>void Pe(),children:`Analyze`}),(0,z.jsx)(`button`,{type:`button`,className:`go-btn`,disabled:!o||j||N||D?.isGameOver,onClick:Fe,children:`AI Move`}),(0,z.jsx)(`button`,{type:`button`,className:`go-btn ${N?`is-danger`:`is-primary`}`,"aria-pressed":N,disabled:!o||!N&&D?.isGameOver,onClick:Ie,children:N?`Stop Autoplay`:`Autoplay`}),(0,z.jsx)(`button`,{type:`button`,className:`go-btn is-emerald`,disabled:!o,onClick:Me,children:`New Game`}),(0,z.jsx)(`span`,{className:`go-action-spacer`,"aria-hidden":`true`}),(0,z.jsx)(`button`,{type:`button`,className:`go-btn is-ghost`,disabled:!o,onClick:Le,children:`Export SGF`}),(0,z.jsx)(`label`,{className:`go-btn is-ghost`,htmlFor:`go-sgf-file-input`,children:`Load SGF`}),(0,z.jsx)(`input`,{id:`go-sgf-file-input`,className:`go-visually-hidden`,type:`file`,accept:`.sgf,text/plain`,onChange:e=>{let t=e.target.files?.[0];e.target.value=``,Re(t)}})]}),D?.isGameOver&&(0,z.jsxs)(`div`,{className:`go-gameover-banner`,role:`status`,"aria-live":`assertive`,children:[(0,z.jsxs)(`span`,{children:[`Final Exact Tromp-Taylor Score: `,ot(D.trompTaylorScoreHalfPts,D.komiHalfPts),` `,`· Captures B:`,D.blackCaptures,` / W:`,D.whiteCaptures]}),(0,z.jsx)(`button`,{type:`button`,className:`go-btn is-primary`,onClick:Me,children:`Play Again`})]})]}),(0,z.jsxs)(`aside`,{className:`go-sidebar`,"aria-label":`Match settings and live neural analysis`,children:[(0,z.jsxs)(`article`,{className:`go-card`,children:[(0,z.jsx)(`h2`,{children:`Match Controls`}),(0,z.jsxs)(`div`,{className:`go-controls-grid`,children:[(0,z.jsxs)(`div`,{className:`go-field`,children:[(0,z.jsx)(`label`,{htmlFor:`go-select-board`,children:`Board Size`}),(0,z.jsx)(`select`,{id:`go-select-board`,value:y,onChange:e=>void Oe(Number(e.target.value)),children:nt.map(e=>(0,z.jsxs)(`option`,{value:e,children:[e,` x `,e,` `,e===19?`(Full)`:e===13?`(Medium)`:e===9?`(Tactical)`:`(Micro)`]},e))})]}),(0,z.jsxs)(`div`,{className:`go-field`,children:[(0,z.jsx)(`label`,{htmlFor:`go-select-color`,children:`Human Plays`}),(0,z.jsxs)(`select`,{id:`go-select-color`,value:x,onChange:e=>je(e.target.value),children:[(0,z.jsx)(`option`,{value:`black`,children:`Black (Moves First)`}),(0,z.jsx)(`option`,{value:`white`,children:`White (AI Moves First)`}),(0,z.jsx)(`option`,{value:`both`,children:`Both (Analysis / Sandbox)`})]})]}),(0,z.jsxs)(`div`,{className:`go-field`,children:[(0,z.jsx)(`label`,{htmlFor:`go-select-diff`,children:`AI Strength`}),(0,z.jsx)(`select`,{id:`go-select-diff`,value:C,onChange:e=>ke(e.target.value),children:Object.values(Ye).map(e=>(0,z.jsx)(`option`,{value:e.id,children:e.label},e.id))})]}),(0,z.jsxs)(`div`,{className:`go-field`,children:[(0,z.jsx)(`label`,{htmlFor:`go-select-backend`,children:`Compute Backend`}),(0,z.jsxs)(`select`,{id:`go-select-backend`,value:T,onChange:e=>void Ae(e.target.value),children:[(0,z.jsx)(`option`,{value:`auto`,children:g?`WebGPU GPU (Auto)`:`Auto (CPU Fallback)`}),(0,z.jsx)(`option`,{value:`cpu`,children:`Pure-Integer CPU (Bit-Exact)`})]})]})]})]}),(0,z.jsxs)(`article`,{className:`go-card`,children:[(0,z.jsx)(`h2`,{children:`Live Evaluation`}),(0,z.jsxs)(`div`,{className:`go-score-strip`,children:[(0,z.jsxs)(`div`,{className:`go-player-box`,children:[(0,z.jsx)(`span`,{className:`go-stone-dot is-black`,"aria-hidden":`true`}),(0,z.jsxs)(`div`,{children:[(0,z.jsxs)(`div`,{className:`go-player-name`,children:[`Black `,x===`black`?`(You)`:x===`white`?`(AI)`:``]}),(0,z.jsxs)(`div`,{className:`go-player-caps`,children:[`Captures: `,D?.blackCaptures??0]})]}),(0,z.jsxs)(`strong`,{className:`go-win-pct`,children:[We.toFixed(1),`%`]})]}),(0,z.jsxs)(`div`,{className:`go-player-box is-right`,children:[(0,z.jsxs)(`strong`,{className:`go-win-pct`,children:[Ge.toFixed(1),`%`]}),(0,z.jsxs)(`div`,{children:[(0,z.jsxs)(`div`,{className:`go-player-name`,children:[`White `,x===`white`?`(You)`:x===`black`?`(AI)`:``]}),(0,z.jsxs)(`div`,{className:`go-player-caps`,children:[`Captures: `,D?.whiteCaptures??0]})]}),(0,z.jsx)(`span`,{className:`go-stone-dot is-white`,"aria-hidden":`true`})]})]}),(0,z.jsxs)(`div`,{className:`go-winbar`,style:{"--go-black-winrate":`${We}%`},role:`img`,"aria-label":`Estimated win probability: Black ${We.toFixed(1)}%, White ${Ge.toFixed(1)}%`,children:[(0,z.jsx)(`div`,{className:`go-winbar-black`}),(0,z.jsx)(`div`,{className:`go-winbar-mid`,"aria-hidden":`true`})]}),(0,z.jsxs)(`dl`,{className:`go-metrics-dl`,children:[(0,z.jsxs)(`div`,{children:[(0,z.jsx)(`dt`,{children:`Position`}),(0,z.jsx)(`dd`,{children:Ke})]}),(0,z.jsxs)(`div`,{children:[(0,z.jsx)(`dt`,{children:`Ply / Komi`}),(0,z.jsxs)(`dd`,{children:[D?.plies??0,` / `,((D?.komiHalfPts??15)/2).toFixed(1)]})]}),(0,z.jsxs)(`div`,{children:[(0,z.jsx)(`dt`,{children:`Search`}),(0,z.jsx)(`dd`,{children:Je?Je.simsDone>0?`${Je.elapsedMs} ms (${Je.simsDone}s)`:`${Je.elapsedMs} ms (1-ply)`:`--`})]})]})]}),(0,z.jsxs)(`article`,{className:`go-card`,children:[(0,z.jsxs)(`h2`,{children:[`Top Candidates & PV (`,Xe,`)`]}),(0,z.jsx)(`p`,{className:`go-card-hint`,children:`Hover a candidate to preview its Principal Variation on the goban. Click any row to play.`}),(0,z.jsx)(`div`,{className:`go-cand-panel`,children:k?.topCandidates?.length>0?(0,z.jsx)(`ol`,{className:`go-cand-list ${j||N?`is-stale`:``}`,children:k.topCandidates.slice(0,6).map((e,t)=>(0,z.jsx)(`li`,{children:(0,z.jsxs)(`button`,{type:`button`,className:`go-cand-btn ${he?.move===e.move?`is-hovered`:``}`,disabled:j||N||!!D?.isGameOver,onMouseEnter:()=>ge(e),onMouseLeave:()=>ge(null),onFocus:()=>ge(e),onBlur:()=>ge(null),onClick:()=>void De(e.move),children:[(0,z.jsx)(`span`,{className:`go-cand-coord`,children:e.coord}),(0,z.jsx)(`span`,{className:`go-cand-visits`,children:e.visits>0?`${e.visits}v`:`${(e.priorPermille/10).toFixed(1)}%`}),(0,z.jsxs)(`span`,{className:`go-cand-win`,children:[(e.winratePermille/10).toFixed(1),`%`]}),(0,z.jsx)(`span`,{className:`go-cand-pv`,children:e.pvCoords.join(` `)})]})},`${e.move}-${t}`))}):(0,z.jsx)(`p`,{className:`go-empty-note`,children:c?`Loading neural policy priors and candidate lines...`:`Play a move or click Analyze to inspect GNN candidate moves and PV lines.`})})]}),(0,z.jsx)(`article`,{className:`go-card`,children:(0,z.jsxs)(`details`,{className:`go-details`,open:!0,children:[(0,z.jsx)(`summary`,{children:`Loaded Checkpoint Info`}),(0,z.jsxs)(`dl`,{className:`go-meta-dl`,children:[(0,z.jsxs)(`div`,{children:[(0,z.jsx)(`dt`,{children:`Generation`}),(0,z.jsx)(`dd`,{children:f?`Gen ${f.generation}`:`--`})]}),(0,z.jsxs)(`div`,{children:[(0,z.jsx)(`dt`,{children:`Checksum`}),(0,z.jsx)(`dd`,{children:f?.checksum||`--`})]}),(0,z.jsxs)(`div`,{children:[(0,z.jsx)(`dt`,{children:`Weights`}),(0,z.jsx)(`dd`,{children:f?`${f.totalWeights.toLocaleString()} (${f.sparsityPct}% sparse)`:`--`})]}),(0,z.jsxs)(`div`,{children:[(0,z.jsx)(`dt`,{children:`Hops / Feats`}),(0,z.jsx)(`dd`,{children:D?`${D.numHops} hops · ${f?.numFeatures??32}-bit`:`--`})]}),(0,z.jsxs)(`div`,{children:[(0,z.jsx)(`dt`,{children:`Tree Reuse`}),(0,z.jsx)(`dd`,{children:Je?`${Je.reusedVisits??0} visits`:`--`})]}),(0,z.jsxs)(`div`,{children:[(0,z.jsx)(`dt`,{children:`Source File`}),(0,z.jsx)(`dd`,{children:u||`None`})]})]})]})}),(0,z.jsx)(`article`,{className:`go-card`,children:(0,z.jsxs)(`details`,{className:`go-details`,children:[(0,z.jsxs)(`summary`,{children:[`Move History (`,D?.moveCoords?.length??0,`)`]}),D?.moveCoords?.length>0?(0,z.jsx)(`ol`,{className:`go-history-list`,children:D.moveCoords.map((e,t)=>(0,z.jsxs)(`li`,{className:`go-history-item ${t===D.moveCoords.length-1?`is-last`:``}`,children:[t+1,`.`,t%2==0?`B`:`W`,`:`,e]},`${t}-${e}`))}):(0,z.jsx)(`p`,{className:`go-empty-note`,children:`No moves played yet.`})]})})]})]}),(0,z.jsxs)(`footer`,{className:`go-status-footer ${re?`is-error`:``}`,children:[(0,z.jsx)(`span`,{role:`status`,"aria-live":`polite`,children:F}),(0,z.jsx)(`span`,{children:`Zero f32 · Pure i32 Dirty Dorf GNN · Bit-Exact WebGPU / CPU`})]})]})}v.createRoot(document.getElementById(`root`)).render((0,z.jsx)(_.StrictMode,{children:(0,z.jsx)(ct,{})}));