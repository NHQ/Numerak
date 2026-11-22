var e=Object.create,t=Object.defineProperty,n=Object.getOwnPropertyDescriptor,r=Object.getOwnPropertyNames,i=Object.getPrototypeOf,a=Object.prototype.hasOwnProperty,o=(e,t)=>()=>(t||(e((t={exports:{}}).exports,t),e=null),t.exports),s=(e,i,o,s)=>{if(i&&typeof i==`object`||typeof i==`function`)for(var c=r(i),l=0,u=c.length,d;l<u;l++)d=c[l],!a.call(e,d)&&d!==o&&t(e,d,{get:(e=>i[e]).bind(null,d),enumerable:!(s=n(i,d))||s.enumerable});return e},c=(n,r,a)=>(a=n==null?{}:e(i(n)),s(r||!n||!n.__esModule?t(a,`default`,{value:n,enumerable:!0}):a,n));(function(){let e=document.createElement(`link`).relList;if(e&&e.supports&&e.supports(`modulepreload`))return;for(let e of document.querySelectorAll(`link[rel="modulepreload"]`))n(e);new MutationObserver(e=>{for(let t of e)if(t.type===`childList`)for(let e of t.addedNodes)e.tagName===`LINK`&&e.rel===`modulepreload`&&n(e)}).observe(document,{childList:!0,subtree:!0});function t(e){let t={};return e.integrity&&(t.integrity=e.integrity),e.referrerPolicy&&(t.referrerPolicy=e.referrerPolicy),e.crossOrigin===`use-credentials`?t.credentials=`include`:e.crossOrigin===`anonymous`?t.credentials=`omit`:t.credentials=`same-origin`,t}function n(e){if(e.ep)return;e.ep=!0;let n=t(e);fetch(e.href,n)}})();var l=o((e=>{var t=Symbol.for(`react.transitional.element`),n=Symbol.for(`react.portal`),r=Symbol.for(`react.fragment`),i=Symbol.for(`react.strict_mode`),a=Symbol.for(`react.profiler`),o=Symbol.for(`react.consumer`),s=Symbol.for(`react.context`),c=Symbol.for(`react.forward_ref`),l=Symbol.for(`react.suspense`),u=Symbol.for(`react.memo`),d=Symbol.for(`react.lazy`),f=Symbol.for(`react.activity`),p=Symbol.iterator;function m(e){return typeof e!=`object`||!e?null:(e=p&&e[p]||e[`@@iterator`],typeof e==`function`?e:null)}var h={isMounted:function(){return!1},enqueueForceUpdate:function(){},enqueueReplaceState:function(){},enqueueSetState:function(){}},g=Object.assign,_={};function v(e,t,n){this.props=e,this.context=t,this.refs=_,this.updater=n||h}v.prototype.isReactComponent={},v.prototype.setState=function(e,t){if(typeof e!=`object`&&typeof e!=`function`&&e!=null)throw Error(`takes an object of state variables to update or a function which returns an object of state variables.`);this.updater.enqueueSetState(this,e,t,`setState`)},v.prototype.forceUpdate=function(e){this.updater.enqueueForceUpdate(this,e,`forceUpdate`)};function y(){}y.prototype=v.prototype;function b(e,t,n){this.props=e,this.context=t,this.refs=_,this.updater=n||h}var x=b.prototype=new y;x.constructor=b,g(x,v.prototype),x.isPureReactComponent=!0;var S=Array.isArray;function C(){}var w={H:null,A:null,T:null,S:null},T=Object.prototype.hasOwnProperty;function E(e,n,r){var i=r.ref;return{$$typeof:t,type:e,key:n,ref:i===void 0?null:i,props:r}}function D(e,t){return E(e.type,t,e.props)}function O(e){return typeof e==`object`&&!!e&&e.$$typeof===t}function ee(e){var t={"=":`=0`,":":`=2`};return`$`+e.replace(/[=:]/g,function(e){return t[e]})}var te=/\/+/g;function ne(e,t){return typeof e==`object`&&e&&e.key!=null?ee(``+e.key):t.toString(36)}function re(e){switch(e.status){case`fulfilled`:return e.value;case`rejected`:throw e.reason;default:switch(typeof e.status==`string`?e.then(C,C):(e.status=`pending`,e.then(function(t){e.status===`pending`&&(e.status=`fulfilled`,e.value=t)},function(t){e.status===`pending`&&(e.status=`rejected`,e.reason=t)})),e.status){case`fulfilled`:return e.value;case`rejected`:throw e.reason}}throw e}function ie(e,r,i,a,o){var s=typeof e;(s===`undefined`||s===`boolean`)&&(e=null);var c=!1;if(e===null)c=!0;else switch(s){case`bigint`:case`string`:case`number`:c=!0;break;case`object`:switch(e.$$typeof){case t:case n:c=!0;break;case d:return c=e._init,ie(c(e._payload),r,i,a,o)}}if(c)return o=o(e),c=a===``?`.`+ne(e,0):a,S(o)?(i=``,c!=null&&(i=c.replace(te,`$&/`)+`/`),ie(o,r,i,``,function(e){return e})):o!=null&&(O(o)&&(o=D(o,i+(o.key==null||e&&e.key===o.key?``:(``+o.key).replace(te,`$&/`)+`/`)+c)),r.push(o)),1;c=0;var l=a===``?`.`:a+`:`;if(S(e))for(var u=0;u<e.length;u++)a=e[u],s=l+ne(a,u),c+=ie(a,r,i,s,o);else if(u=m(e),typeof u==`function`)for(e=u.call(e),u=0;!(a=e.next()).done;)a=a.value,s=l+ne(a,u++),c+=ie(a,r,i,s,o);else if(s===`object`){if(typeof e.then==`function`)return ie(re(e),r,i,a,o);throw r=String(e),Error(`Objects are not valid as a React child (found: `+(r===`[object Object]`?`object with keys {`+Object.keys(e).join(`, `)+`}`:r)+`). If you meant to render a collection of children, use an array instead.`)}return c}function ae(e,t,n){if(e==null)return e;var r=[],i=0;return ie(e,r,``,``,function(e){return t.call(n,e,i++)}),r}function oe(e){if(e._status===-1){var t=e._result;t=t(),t.then(function(t){(e._status===0||e._status===-1)&&(e._status=1,e._result=t)},function(t){(e._status===0||e._status===-1)&&(e._status=2,e._result=t)}),e._status===-1&&(e._status=0,e._result=t)}if(e._status===1)return e._result.default;throw e._result}var k=typeof reportError==`function`?reportError:function(e){if(typeof window==`object`&&typeof window.ErrorEvent==`function`){var t=new window.ErrorEvent(`error`,{bubbles:!0,cancelable:!0,message:typeof e==`object`&&e&&typeof e.message==`string`?String(e.message):String(e),error:e});if(!window.dispatchEvent(t))return}else if(typeof process==`object`&&typeof process.emit==`function`){process.emit(`uncaughtException`,e);return}console.error(e)},A={map:ae,forEach:function(e,t,n){ae(e,function(){t.apply(this,arguments)},n)},count:function(e){var t=0;return ae(e,function(){t++}),t},toArray:function(e){return ae(e,function(e){return e})||[]},only:function(e){if(!O(e))throw Error(`React.Children.only expected to receive a single React element child.`);return e}};e.Activity=f,e.Children=A,e.Component=v,e.Fragment=r,e.Profiler=a,e.PureComponent=b,e.StrictMode=i,e.Suspense=l,e.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE=w,e.__COMPILER_RUNTIME={__proto__:null,c:function(e){return w.H.useMemoCache(e)}},e.cache=function(e){return function(){return e.apply(null,arguments)}},e.cacheSignal=function(){return null},e.cloneElement=function(e,t,n){if(e==null)throw Error(`The argument must be a React element, but you passed `+e+`.`);var r=g({},e.props),i=e.key;if(t!=null)for(a in t.key!==void 0&&(i=``+t.key),t)!T.call(t,a)||a===`key`||a===`__self`||a===`__source`||a===`ref`&&t.ref===void 0||(r[a]=t[a]);var a=arguments.length-2;if(a===1)r.children=n;else if(1<a){for(var o=Array(a),s=0;s<a;s++)o[s]=arguments[s+2];r.children=o}return E(e.type,i,r)},e.createContext=function(e){return e={$$typeof:s,_currentValue:e,_currentValue2:e,_threadCount:0,Provider:null,Consumer:null},e.Provider=e,e.Consumer={$$typeof:o,_context:e},e},e.createElement=function(e,t,n){var r,i={},a=null;if(t!=null)for(r in t.key!==void 0&&(a=``+t.key),t)T.call(t,r)&&r!==`key`&&r!==`__self`&&r!==`__source`&&(i[r]=t[r]);var o=arguments.length-2;if(o===1)i.children=n;else if(1<o){for(var s=Array(o),c=0;c<o;c++)s[c]=arguments[c+2];i.children=s}if(e&&e.defaultProps)for(r in o=e.defaultProps,o)i[r]===void 0&&(i[r]=o[r]);return E(e,a,i)},e.createRef=function(){return{current:null}},e.forwardRef=function(e){return{$$typeof:c,render:e}},e.isValidElement=O,e.lazy=function(e){return{$$typeof:d,_payload:{_status:-1,_result:e},_init:oe}},e.memo=function(e,t){return{$$typeof:u,type:e,compare:t===void 0?null:t}},e.startTransition=function(e){var t=w.T,n={};w.T=n;try{var r=e(),i=w.S;i!==null&&i(n,r),typeof r==`object`&&r&&typeof r.then==`function`&&r.then(C,k)}catch(e){k(e)}finally{t!==null&&n.types!==null&&(t.types=n.types),w.T=t}},e.unstable_useCacheRefresh=function(){return w.H.useCacheRefresh()},e.use=function(e){return w.H.use(e)},e.useActionState=function(e,t,n){return w.H.useActionState(e,t,n)},e.useCallback=function(e,t){return w.H.useCallback(e,t)},e.useContext=function(e){return w.H.useContext(e)},e.useDebugValue=function(){},e.useDeferredValue=function(e,t){return w.H.useDeferredValue(e,t)},e.useEffect=function(e,t){return w.H.useEffect(e,t)},e.useEffectEvent=function(e){return w.H.useEffectEvent(e)},e.useId=function(){return w.H.useId()},e.useImperativeHandle=function(e,t,n){return w.H.useImperativeHandle(e,t,n)},e.useInsertionEffect=function(e,t){return w.H.useInsertionEffect(e,t)},e.useLayoutEffect=function(e,t){return w.H.useLayoutEffect(e,t)},e.useMemo=function(e,t){return w.H.useMemo(e,t)},e.useOptimistic=function(e,t){return w.H.useOptimistic(e,t)},e.useReducer=function(e,t,n){return w.H.useReducer(e,t,n)},e.useRef=function(e){return w.H.useRef(e)},e.useState=function(e){return w.H.useState(e)},e.useSyncExternalStore=function(e,t,n){return w.H.useSyncExternalStore(e,t,n)},e.useTransition=function(){return w.H.useTransition()},e.version=`19.2.7`})),u=o(((e,t)=>{t.exports=l()})),d=o((e=>{function t(e,t){var n=e.length;e.push(t);a:for(;0<n;){var r=n-1>>>1,a=e[r];if(0<i(a,t))e[r]=t,e[n]=a,n=r;else break a}}function n(e){return e.length===0?null:e[0]}function r(e){if(e.length===0)return null;var t=e[0],n=e.pop();if(n!==t){e[0]=n;a:for(var r=0,a=e.length,o=a>>>1;r<o;){var s=2*(r+1)-1,c=e[s],l=s+1,u=e[l];if(0>i(c,n))l<a&&0>i(u,c)?(e[r]=u,e[l]=n,r=l):(e[r]=c,e[s]=n,r=s);else if(l<a&&0>i(u,n))e[r]=u,e[l]=n,r=l;else break a}}return t}function i(e,t){var n=e.sortIndex-t.sortIndex;return n===0?e.id-t.id:n}if(e.unstable_now=void 0,typeof performance==`object`&&typeof performance.now==`function`){var a=performance;e.unstable_now=function(){return a.now()}}else{var o=Date,s=o.now();e.unstable_now=function(){return o.now()-s}}var c=[],l=[],u=1,d=null,f=3,p=!1,m=!1,h=!1,g=!1,_=typeof setTimeout==`function`?setTimeout:null,v=typeof clearTimeout==`function`?clearTimeout:null,y=typeof setImmediate<`u`?setImmediate:null;function b(e){for(var i=n(l);i!==null;){if(i.callback===null)r(l);else if(i.startTime<=e)r(l),i.sortIndex=i.expirationTime,t(c,i);else break;i=n(l)}}function x(e){if(h=!1,b(e),!m)if(n(c)!==null)m=!0,S||(S=!0,O());else{var t=n(l);t!==null&&ne(x,t.startTime-e)}}var S=!1,C=-1,w=5,T=-1;function E(){return g?!0:!(e.unstable_now()-T<w)}function D(){if(g=!1,S){var t=e.unstable_now();T=t;var i=!0;try{a:{m=!1,h&&(h=!1,v(C),C=-1),p=!0;var a=f;try{b:{for(b(t),d=n(c);d!==null&&!(d.expirationTime>t&&E());){var o=d.callback;if(typeof o==`function`){d.callback=null,f=d.priorityLevel;var s=o(d.expirationTime<=t);if(t=e.unstable_now(),typeof s==`function`){d.callback=s,b(t),i=!0;break b}d===n(c)&&r(c),b(t)}else r(c);d=n(c)}if(d!==null)i=!0;else{var u=n(l);u!==null&&ne(x,u.startTime-t),i=!1}}break a}finally{d=null,f=a,p=!1}i=void 0}}finally{i?O():S=!1}}}var O;if(typeof y==`function`)O=function(){y(D)};else if(typeof MessageChannel<`u`){var ee=new MessageChannel,te=ee.port2;ee.port1.onmessage=D,O=function(){te.postMessage(null)}}else O=function(){_(D,0)};function ne(t,n){C=_(function(){t(e.unstable_now())},n)}e.unstable_IdlePriority=5,e.unstable_ImmediatePriority=1,e.unstable_LowPriority=4,e.unstable_NormalPriority=3,e.unstable_Profiling=null,e.unstable_UserBlockingPriority=2,e.unstable_cancelCallback=function(e){e.callback=null},e.unstable_forceFrameRate=function(e){0>e||125<e?console.error(`forceFrameRate takes a positive int between 0 and 125, forcing frame rates higher than 125 fps is not supported`):w=0<e?Math.floor(1e3/e):5},e.unstable_getCurrentPriorityLevel=function(){return f},e.unstable_next=function(e){switch(f){case 1:case 2:case 3:var t=3;break;default:t=f}var n=f;f=t;try{return e()}finally{f=n}},e.unstable_requestPaint=function(){g=!0},e.unstable_runWithPriority=function(e,t){switch(e){case 1:case 2:case 3:case 4:case 5:break;default:e=3}var n=f;f=e;try{return t()}finally{f=n}},e.unstable_scheduleCallback=function(r,i,a){var o=e.unstable_now();switch(typeof a==`object`&&a?(a=a.delay,a=typeof a==`number`&&0<a?o+a:o):a=o,r){case 1:var s=-1;break;case 2:s=250;break;case 5:s=1073741823;break;case 4:s=1e4;break;default:s=5e3}return s=a+s,r={id:u++,callback:i,priorityLevel:r,startTime:a,expirationTime:s,sortIndex:-1},a>o?(r.sortIndex=a,t(l,r),n(c)===null&&r===n(l)&&(h?(v(C),C=-1):h=!0,ne(x,a-o))):(r.sortIndex=s,t(c,r),m||p||(m=!0,S||(S=!0,O()))),r},e.unstable_shouldYield=E,e.unstable_wrapCallback=function(e){var t=f;return function(){var n=f;f=t;try{return e.apply(this,arguments)}finally{f=n}}}})),f=o(((e,t)=>{t.exports=d()})),p=o((e=>{var t=u();function n(e){var t=`https://react.dev/errors/`+e;if(1<arguments.length){t+=`?args[]=`+encodeURIComponent(arguments[1]);for(var n=2;n<arguments.length;n++)t+=`&args[]=`+encodeURIComponent(arguments[n])}return`Minified React error #`+e+`; visit `+t+` for the full message or use the non-minified dev environment for full errors and additional helpful warnings.`}function r(){}var i={d:{f:r,r:function(){throw Error(n(522))},D:r,C:r,L:r,m:r,X:r,S:r,M:r},p:0,findDOMNode:null},a=Symbol.for(`react.portal`);function o(e,t,n){var r=3<arguments.length&&arguments[3]!==void 0?arguments[3]:null;return{$$typeof:a,key:r==null?null:``+r,children:e,containerInfo:t,implementation:n}}var s=t.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;function c(e,t){if(e===`font`)return``;if(typeof t==`string`)return t===`use-credentials`?t:``}e.__DOM_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE=i,e.createPortal=function(e,t){var r=2<arguments.length&&arguments[2]!==void 0?arguments[2]:null;if(!t||t.nodeType!==1&&t.nodeType!==9&&t.nodeType!==11)throw Error(n(299));return o(e,t,null,r)},e.flushSync=function(e){var t=s.T,n=i.p;try{if(s.T=null,i.p=2,e)return e()}finally{s.T=t,i.p=n,i.d.f()}},e.preconnect=function(e,t){typeof e==`string`&&(t?(t=t.crossOrigin,t=typeof t==`string`?t===`use-credentials`?t:``:void 0):t=null,i.d.C(e,t))},e.prefetchDNS=function(e){typeof e==`string`&&i.d.D(e)},e.preinit=function(e,t){if(typeof e==`string`&&t&&typeof t.as==`string`){var n=t.as,r=c(n,t.crossOrigin),a=typeof t.integrity==`string`?t.integrity:void 0,o=typeof t.fetchPriority==`string`?t.fetchPriority:void 0;n===`style`?i.d.S(e,typeof t.precedence==`string`?t.precedence:void 0,{crossOrigin:r,integrity:a,fetchPriority:o}):n===`script`&&i.d.X(e,{crossOrigin:r,integrity:a,fetchPriority:o,nonce:typeof t.nonce==`string`?t.nonce:void 0})}},e.preinitModule=function(e,t){if(typeof e==`string`)if(typeof t==`object`&&t){if(t.as==null||t.as===`script`){var n=c(t.as,t.crossOrigin);i.d.M(e,{crossOrigin:n,integrity:typeof t.integrity==`string`?t.integrity:void 0,nonce:typeof t.nonce==`string`?t.nonce:void 0})}}else t??i.d.M(e)},e.preload=function(e,t){if(typeof e==`string`&&typeof t==`object`&&t&&typeof t.as==`string`){var n=t.as,r=c(n,t.crossOrigin);i.d.L(e,n,{crossOrigin:r,integrity:typeof t.integrity==`string`?t.integrity:void 0,nonce:typeof t.nonce==`string`?t.nonce:void 0,type:typeof t.type==`string`?t.type:void 0,fetchPriority:typeof t.fetchPriority==`string`?t.fetchPriority:void 0,referrerPolicy:typeof t.referrerPolicy==`string`?t.referrerPolicy:void 0,imageSrcSet:typeof t.imageSrcSet==`string`?t.imageSrcSet:void 0,imageSizes:typeof t.imageSizes==`string`?t.imageSizes:void 0,media:typeof t.media==`string`?t.media:void 0})}},e.preloadModule=function(e,t){if(typeof e==`string`)if(t){var n=c(t.as,t.crossOrigin);i.d.m(e,{as:typeof t.as==`string`&&t.as!==`script`?t.as:void 0,crossOrigin:n,integrity:typeof t.integrity==`string`?t.integrity:void 0})}else i.d.m(e)},e.requestFormReset=function(e){i.d.r(e)},e.unstable_batchedUpdates=function(e,t){return e(t)},e.useFormState=function(e,t,n){return s.H.useFormState(e,t,n)},e.useFormStatus=function(){return s.H.useHostTransitionStatus()},e.version=`19.2.7`})),m=o(((e,t)=>{function n(){if(!(typeof __REACT_DEVTOOLS_GLOBAL_HOOK__>`u`||typeof __REACT_DEVTOOLS_GLOBAL_HOOK__.checkDCE!=`function`))try{__REACT_DEVTOOLS_GLOBAL_HOOK__.checkDCE(n)}catch(e){console.error(e)}}n(),t.exports=p()})),h=o((e=>{var t=f(),n=u(),r=m();function i(e){var t=`https://react.dev/errors/`+e;if(1<arguments.length){t+=`?args[]=`+encodeURIComponent(arguments[1]);for(var n=2;n<arguments.length;n++)t+=`&args[]=`+encodeURIComponent(arguments[n])}return`Minified React error #`+e+`; visit `+t+` for the full message or use the non-minified dev environment for full errors and additional helpful warnings.`}function a(e){return!(!e||e.nodeType!==1&&e.nodeType!==9&&e.nodeType!==11)}function o(e){var t=e,n=e;if(e.alternate)for(;t.return;)t=t.return;else{e=t;do t=e,t.flags&4098&&(n=t.return),e=t.return;while(e)}return t.tag===3?n:null}function s(e){if(e.tag===13){var t=e.memoizedState;if(t===null&&(e=e.alternate,e!==null&&(t=e.memoizedState)),t!==null)return t.dehydrated}return null}function c(e){if(e.tag===31){var t=e.memoizedState;if(t===null&&(e=e.alternate,e!==null&&(t=e.memoizedState)),t!==null)return t.dehydrated}return null}function l(e){if(o(e)!==e)throw Error(i(188))}function d(e){var t=e.alternate;if(!t){if(t=o(e),t===null)throw Error(i(188));return t===e?e:null}for(var n=e,r=t;;){var a=n.return;if(a===null)break;var s=a.alternate;if(s===null){if(r=a.return,r!==null){n=r;continue}break}if(a.child===s.child){for(s=a.child;s;){if(s===n)return l(a),e;if(s===r)return l(a),t;s=s.sibling}throw Error(i(188))}if(n.return!==r.return)n=a,r=s;else{for(var c=!1,u=a.child;u;){if(u===n){c=!0,n=a,r=s;break}if(u===r){c=!0,r=a,n=s;break}u=u.sibling}if(!c){for(u=s.child;u;){if(u===n){c=!0,n=s,r=a;break}if(u===r){c=!0,r=s,n=a;break}u=u.sibling}if(!c)throw Error(i(189))}}if(n.alternate!==r)throw Error(i(190))}if(n.tag!==3)throw Error(i(188));return n.stateNode.current===n?e:t}function p(e){var t=e.tag;if(t===5||t===26||t===27||t===6)return e;for(e=e.child;e!==null;){if(t=p(e),t!==null)return t;e=e.sibling}return null}var h=Object.assign,g=Symbol.for(`react.element`),_=Symbol.for(`react.transitional.element`),v=Symbol.for(`react.portal`),y=Symbol.for(`react.fragment`),b=Symbol.for(`react.strict_mode`),x=Symbol.for(`react.profiler`),S=Symbol.for(`react.consumer`),C=Symbol.for(`react.context`),w=Symbol.for(`react.forward_ref`),T=Symbol.for(`react.suspense`),E=Symbol.for(`react.suspense_list`),D=Symbol.for(`react.memo`),O=Symbol.for(`react.lazy`),ee=Symbol.for(`react.activity`),te=Symbol.for(`react.memo_cache_sentinel`),ne=Symbol.iterator;function re(e){return typeof e!=`object`||!e?null:(e=ne&&e[ne]||e[`@@iterator`],typeof e==`function`?e:null)}var ie=Symbol.for(`react.client.reference`);function ae(e){if(e==null)return null;if(typeof e==`function`)return e.$$typeof===ie?null:e.displayName||e.name||null;if(typeof e==`string`)return e;switch(e){case y:return`Fragment`;case x:return`Profiler`;case b:return`StrictMode`;case T:return`Suspense`;case E:return`SuspenseList`;case ee:return`Activity`}if(typeof e==`object`)switch(e.$$typeof){case v:return`Portal`;case C:return e.displayName||`Context`;case S:return(e._context.displayName||`Context`)+`.Consumer`;case w:var t=e.render;return e=e.displayName,e||=(e=t.displayName||t.name||``,e===``?`ForwardRef`:`ForwardRef(`+e+`)`),e;case D:return t=e.displayName||null,t===null?ae(e.type)||`Memo`:t;case O:t=e._payload,e=e._init;try{return ae(e(t))}catch{}}return null}var oe=Array.isArray,k=n.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE,A=r.__DOM_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE,se={pending:!1,data:null,method:null,action:null},ce=[],j=-1;function M(e){return{current:e}}function le(e){0>j||(e.current=ce[j],ce[j]=null,j--)}function N(e,t){j++,ce[j]=e.current,e.current=t}var ue=M(null),de=M(null),fe=M(null),P=M(null);function F(e,t){switch(N(fe,t),N(de,e),N(ue,null),t.nodeType){case 9:case 11:e=(e=t.documentElement)&&(e=e.namespaceURI)?Vd(e):0;break;default:if(e=t.tagName,t=t.namespaceURI)t=Vd(t),e=Hd(t,e);else switch(e){case`svg`:e=1;break;case`math`:e=2;break;default:e=0}}le(ue),N(ue,e)}function pe(){le(ue),le(de),le(fe)}function me(e){e.memoizedState!==null&&N(P,e);var t=ue.current,n=Hd(t,e.type);t!==n&&(N(de,e),N(ue,n))}function he(e){de.current===e&&(le(ue),le(de)),P.current===e&&(le(P),Qf._currentValue=se)}var ge,_e;function ve(e){if(ge===void 0)try{throw Error()}catch(e){var t=e.stack.trim().match(/\n( *(at )?)/);ge=t&&t[1]||``,_e=-1<e.stack.indexOf(`
    at`)?` (<anonymous>)`:-1<e.stack.indexOf(`@`)?`@unknown:0:0`:``}return`
`+ge+e+_e}var ye=!1;function be(e,t){if(!e||ye)return``;ye=!0;var n=Error.prepareStackTrace;Error.prepareStackTrace=void 0;try{var r={DetermineComponentFrameRoot:function(){try{if(t){var n=function(){throw Error()};if(Object.defineProperty(n.prototype,"props",{set:function(){throw Error()}}),typeof Reflect==`object`&&Reflect.construct){try{Reflect.construct(n,[])}catch(e){var r=e}Reflect.construct(e,[],n)}else{try{n.call()}catch(e){r=e}e.call(n.prototype)}}else{try{throw Error()}catch(e){r=e}(n=e())&&typeof n.catch==`function`&&n.catch(function(){})}}catch(e){if(e&&r&&typeof e.stack==`string`)return[e.stack,r.stack]}return[null,null]}};r.DetermineComponentFrameRoot.displayName=`DetermineComponentFrameRoot`;var i=Object.getOwnPropertyDescriptor(r.DetermineComponentFrameRoot,`name`);i&&i.configurable&&Object.defineProperty(r.DetermineComponentFrameRoot,"name",{value:`DetermineComponentFrameRoot`});var a=r.DetermineComponentFrameRoot(),o=a[0],s=a[1];if(o&&s){var c=o.split(`
`),l=s.split(`
`);for(i=r=0;r<c.length&&!c[r].includes(`DetermineComponentFrameRoot`);)r++;for(;i<l.length&&!l[i].includes(`DetermineComponentFrameRoot`);)i++;if(r===c.length||i===l.length)for(r=c.length-1,i=l.length-1;1<=r&&0<=i&&c[r]!==l[i];)i--;for(;1<=r&&0<=i;r--,i--)if(c[r]!==l[i]){if(r!==1||i!==1)do if(r--,i--,0>i||c[r]!==l[i]){var u=`
`+c[r].replace(` at new `,` at `);return e.displayName&&u.includes(`<anonymous>`)&&(u=u.replace(`<anonymous>`,e.displayName)),u}while(1<=r&&0<=i);break}}}finally{ye=!1,Error.prepareStackTrace=n}return(n=e?e.displayName||e.name:``)?ve(n):``}function xe(e,t){switch(e.tag){case 26:case 27:case 5:return ve(e.type);case 16:return ve(`Lazy`);case 13:return e.child!==t&&t!==null?ve(`Suspense Fallback`):ve(`Suspense`);case 19:return ve(`SuspenseList`);case 0:case 15:return be(e.type,!1);case 11:return be(e.type.render,!1);case 1:return be(e.type,!0);case 31:return ve(`Activity`);default:return``}}function Se(e){try{var t=``,n=null;do t+=xe(e,n),n=e,e=e.return;while(e);return t}catch(e){return`
Error generating stack: `+e.message+`
`+e.stack}}var Ce=Object.prototype.hasOwnProperty,we=t.unstable_scheduleCallback,Te=t.unstable_cancelCallback,Ee=t.unstable_shouldYield,De=t.unstable_requestPaint,Oe=t.unstable_now,ke=t.unstable_getCurrentPriorityLevel,Ae=t.unstable_ImmediatePriority,je=t.unstable_UserBlockingPriority,Me=t.unstable_NormalPriority,Ne=t.unstable_LowPriority,Pe=t.unstable_IdlePriority,Fe=t.log,Ie=t.unstable_setDisableYieldValue,Le=null,Re=null;function ze(e){if(typeof Fe==`function`&&Ie(e),Re&&typeof Re.setStrictMode==`function`)try{Re.setStrictMode(Le,e)}catch{}}var Be=Math.clz32?Math.clz32:Ue,Ve=Math.log,He=Math.LN2;function Ue(e){return e>>>=0,e===0?32:31-(Ve(e)/He|0)|0}var We=256,I=262144,L=4194304;function Ge(e){var t=e&42;if(t!==0)return t;switch(e&-e){case 1:return 1;case 2:return 2;case 4:return 4;case 8:return 8;case 16:return 16;case 32:return 32;case 64:return 64;case 128:return 128;case 256:case 512:case 1024:case 2048:case 4096:case 8192:case 16384:case 32768:case 65536:case 131072:return e&261888;case 262144:case 524288:case 1048576:case 2097152:return e&3932160;case 4194304:case 8388608:case 16777216:case 33554432:return e&62914560;case 67108864:return 67108864;case 134217728:return 134217728;case 268435456:return 268435456;case 536870912:return 536870912;case 1073741824:return 0;default:return e}}function Ke(e,t,n){var r=e.pendingLanes;if(r===0)return 0;var i=0,a=e.suspendedLanes,o=e.pingedLanes;e=e.warmLanes;var s=r&134217727;return s===0?(s=r&~a,s===0?o===0?n||(n=r&~e,n!==0&&(i=Ge(n))):i=Ge(o):i=Ge(s)):(r=s&~a,r===0?(o&=s,o===0?n||(n=s&~e,n!==0&&(i=Ge(n))):i=Ge(o)):i=Ge(r)),i===0?0:t!==0&&t!==i&&(t&a)===0&&(a=i&-i,n=t&-t,a>=n||a===32&&n&4194048)?t:i}function qe(e,t){return(e.pendingLanes&~(e.suspendedLanes&~e.pingedLanes)&t)===0}function Je(e,t){switch(e){case 1:case 2:case 4:case 8:case 64:return t+250;case 16:case 32:case 128:case 256:case 512:case 1024:case 2048:case 4096:case 8192:case 16384:case 32768:case 65536:case 131072:case 262144:case 524288:case 1048576:case 2097152:return t+5e3;case 4194304:case 8388608:case 16777216:case 33554432:return-1;case 67108864:case 134217728:case 268435456:case 536870912:case 1073741824:return-1;default:return-1}}function Ye(){var e=L;return L<<=1,!(L&62914560)&&(L=4194304),e}function Xe(e){for(var t=[],n=0;31>n;n++)t.push(e);return t}function Ze(e,t){e.pendingLanes|=t,t!==268435456&&(e.suspendedLanes=0,e.pingedLanes=0,e.warmLanes=0)}function Qe(e,t,n,r,i,a){var o=e.pendingLanes;e.pendingLanes=n,e.suspendedLanes=0,e.pingedLanes=0,e.warmLanes=0,e.expiredLanes&=n,e.entangledLanes&=n,e.errorRecoveryDisabledLanes&=n,e.shellSuspendCounter=0;var s=e.entanglements,c=e.expirationTimes,l=e.hiddenUpdates;for(n=o&~n;0<n;){var u=31-Be(n),d=1<<u;s[u]=0,c[u]=-1;var f=l[u];if(f!==null)for(l[u]=null,u=0;u<f.length;u++){var p=f[u];p!==null&&(p.lane&=-536870913)}n&=~d}r!==0&&$e(e,r,0),a!==0&&i===0&&e.tag!==0&&(e.suspendedLanes|=a&~(o&~t))}function $e(e,t,n){e.pendingLanes|=t,e.suspendedLanes&=~t;var r=31-Be(t);e.entangledLanes|=t,e.entanglements[r]=e.entanglements[r]|1073741824|n&261930}function et(e,t){var n=e.entangledLanes|=t;for(e=e.entanglements;n;){var r=31-Be(n),i=1<<r;i&t|e[r]&t&&(e[r]|=t),n&=~i}}function tt(e,t){var n=t&-t;return n=n&42?1:nt(n),(n&(e.suspendedLanes|t))===0?n:0}function nt(e){switch(e){case 2:e=1;break;case 8:e=4;break;case 32:e=16;break;case 256:case 512:case 1024:case 2048:case 4096:case 8192:case 16384:case 32768:case 65536:case 131072:case 262144:case 524288:case 1048576:case 2097152:case 4194304:case 8388608:case 16777216:case 33554432:e=128;break;case 268435456:e=134217728;break;default:e=0}return e}function rt(e){return e&=-e,2<e?8<e?e&134217727?32:268435456:8:2}function it(){var e=A.p;return e===0?(e=window.event,e===void 0?32:mp(e.type)):e}function at(e,t){var n=A.p;try{return A.p=e,t()}finally{A.p=n}}var ot=Math.random().toString(36).slice(2),st=`__reactFiber$`+ot,ct=`__reactProps$`+ot,lt=`__reactContainer$`+ot,ut=`__reactEvents$`+ot,dt=`__reactListeners$`+ot,ft=`__reactHandles$`+ot,pt=`__reactResources$`+ot,mt=`__reactMarker$`+ot;function ht(e){delete e[st],delete e[ct],delete e[ut],delete e[dt],delete e[ft]}function R(e){var t=e[st];if(t)return t;for(var n=e.parentNode;n;){if(t=n[lt]||n[st]){if(n=t.alternate,t.child!==null||n!==null&&n.child!==null)for(e=df(e);e!==null;){if(n=e[st])return n;e=df(e)}return t}e=n,n=e.parentNode}return null}function gt(e){if(e=e[st]||e[lt]){var t=e.tag;if(t===5||t===6||t===13||t===31||t===26||t===27||t===3)return e}return null}function _t(e){var t=e.tag;if(t===5||t===26||t===27||t===6)return e.stateNode;throw Error(i(33))}function vt(e){var t=e[pt];return t||=e[pt]={hoistableStyles:new Map,hoistableScripts:new Map},t}function yt(e){e[mt]=!0}var bt=new Set,xt={};function St(e,t){Ct(e,t),Ct(e+`Capture`,t)}function Ct(e,t){for(xt[e]=t,e=0;e<t.length;e++)bt.add(t[e])}var wt=RegExp(`^[:A-Z_a-z\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u02FF\\u0370-\\u037D\\u037F-\\u1FFF\\u200C-\\u200D\\u2070-\\u218F\\u2C00-\\u2FEF\\u3001-\\uD7FF\\uF900-\\uFDCF\\uFDF0-\\uFFFD][:A-Z_a-z\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u02FF\\u0370-\\u037D\\u037F-\\u1FFF\\u200C-\\u200D\\u2070-\\u218F\\u2C00-\\u2FEF\\u3001-\\uD7FF\\uF900-\\uFDCF\\uFDF0-\\uFFFD\\-.0-9\\u00B7\\u0300-\\u036F\\u203F-\\u2040]*$`),Tt={},Et={};function Dt(e){return Ce.call(Et,e)?!0:Ce.call(Tt,e)?!1:wt.test(e)?Et[e]=!0:(Tt[e]=!0,!1)}function Ot(e,t,n){if(Dt(t))if(n===null)e.removeAttribute(t);else{switch(typeof n){case`undefined`:case`function`:case`symbol`:e.removeAttribute(t);return;case`boolean`:var r=t.toLowerCase().slice(0,5);if(r!==`data-`&&r!==`aria-`){e.removeAttribute(t);return}}e.setAttribute(t,``+n)}}function kt(e,t,n){if(n===null)e.removeAttribute(t);else{switch(typeof n){case`undefined`:case`function`:case`symbol`:case`boolean`:e.removeAttribute(t);return}e.setAttribute(t,``+n)}}function At(e,t,n,r){if(r===null)e.removeAttribute(n);else{switch(typeof r){case`undefined`:case`function`:case`symbol`:case`boolean`:e.removeAttribute(n);return}e.setAttributeNS(t,n,``+r)}}function jt(e){switch(typeof e){case`bigint`:case`boolean`:case`number`:case`string`:case`undefined`:return e;case`object`:return e;default:return``}}function Mt(e){var t=e.type;return(e=e.nodeName)&&e.toLowerCase()===`input`&&(t===`checkbox`||t===`radio`)}function Nt(e,t,n){var r=Object.getOwnPropertyDescriptor(e.constructor.prototype,t);if(!e.hasOwnProperty(t)&&r!==void 0&&typeof r.get==`function`&&typeof r.set==`function`){var i=r.get,a=r.set;return Object.defineProperty(e,t,{configurable:!0,get:function(){return i.call(this)},set:function(e){n=``+e,a.call(this,e)}}),Object.defineProperty(e,t,{enumerable:r.enumerable}),{getValue:function(){return n},setValue:function(e){n=``+e},stopTracking:function(){e._valueTracker=null,delete e[t]}}}}function Pt(e){if(!e._valueTracker){var t=Mt(e)?`checked`:`value`;e._valueTracker=Nt(e,t,``+e[t])}}function Ft(e){if(!e)return!1;var t=e._valueTracker;if(!t)return!0;var n=t.getValue(),r=``;return e&&(r=Mt(e)?e.checked?`true`:`false`:e.value),e=r,e===n?!1:(t.setValue(e),!0)}function It(e){if(e||=typeof document<`u`?document:void 0,e===void 0)return null;try{return e.activeElement||e.body}catch{return e.body}}var Lt=/[\n"\\]/g;function Rt(e){return e.replace(Lt,function(e){return`\\`+e.charCodeAt(0).toString(16)+` `})}function zt(e,t,n,r,i,a,o,s){e.name=``,o!=null&&typeof o!=`function`&&typeof o!=`symbol`&&typeof o!=`boolean`?e.type=o:e.removeAttribute(`type`),t==null?o!==`submit`&&o!==`reset`||e.removeAttribute(`value`):o===`number`?(t===0&&e.value===``||e.value!=t)&&(e.value=``+jt(t)):e.value!==``+jt(t)&&(e.value=``+jt(t)),t==null?n==null?r!=null&&e.removeAttribute(`value`):Vt(e,o,jt(n)):Vt(e,o,jt(t)),i==null&&a!=null&&(e.defaultChecked=!!a),i!=null&&(e.checked=i&&typeof i!=`function`&&typeof i!=`symbol`),s!=null&&typeof s!=`function`&&typeof s!=`symbol`&&typeof s!=`boolean`?e.name=``+jt(s):e.removeAttribute(`name`)}function Bt(e,t,n,r,i,a,o,s){if(a!=null&&typeof a!=`function`&&typeof a!=`symbol`&&typeof a!=`boolean`&&(e.type=a),t!=null||n!=null){if(!(a!==`submit`&&a!==`reset`||t!=null)){Pt(e);return}n=n==null?``:``+jt(n),t=t==null?n:``+jt(t),s||t===e.value||(e.value=t),e.defaultValue=t}r??=i,r=typeof r!=`function`&&typeof r!=`symbol`&&!!r,e.checked=s?e.checked:!!r,e.defaultChecked=!!r,o!=null&&typeof o!=`function`&&typeof o!=`symbol`&&typeof o!=`boolean`&&(e.name=o),Pt(e)}function Vt(e,t,n){t===`number`&&It(e.ownerDocument)===e||e.defaultValue===``+n||(e.defaultValue=``+n)}function Ht(e,t,n,r){if(e=e.options,t){t={};for(var i=0;i<n.length;i++)t[`$`+n[i]]=!0;for(n=0;n<e.length;n++)i=t.hasOwnProperty(`$`+e[n].value),e[n].selected!==i&&(e[n].selected=i),i&&r&&(e[n].defaultSelected=!0)}else{for(n=``+jt(n),t=null,i=0;i<e.length;i++){if(e[i].value===n){e[i].selected=!0,r&&(e[i].defaultSelected=!0);return}t!==null||e[i].disabled||(t=e[i])}t!==null&&(t.selected=!0)}}function Ut(e,t,n){if(t!=null&&(t=``+jt(t),t!==e.value&&(e.value=t),n==null)){e.defaultValue!==t&&(e.defaultValue=t);return}e.defaultValue=n==null?``:``+jt(n)}function Wt(e,t,n,r){if(t==null){if(r!=null){if(n!=null)throw Error(i(92));if(oe(r)){if(1<r.length)throw Error(i(93));r=r[0]}n=r}n??=``,t=n}n=jt(t),e.defaultValue=n,r=e.textContent,r===n&&r!==``&&r!==null&&(e.value=r),Pt(e)}function Gt(e,t){if(t){var n=e.firstChild;if(n&&n===e.lastChild&&n.nodeType===3){n.nodeValue=t;return}}e.textContent=t}var Kt=new Set(`animationIterationCount aspectRatio borderImageOutset borderImageSlice borderImageWidth boxFlex boxFlexGroup boxOrdinalGroup columnCount columns flex flexGrow flexPositive flexShrink flexNegative flexOrder gridArea gridRow gridRowEnd gridRowSpan gridRowStart gridColumn gridColumnEnd gridColumnSpan gridColumnStart fontWeight lineClamp lineHeight opacity order orphans scale tabSize widows zIndex zoom fillOpacity floodOpacity stopOpacity strokeDasharray strokeDashoffset strokeMiterlimit strokeOpacity strokeWidth MozAnimationIterationCount MozBoxFlex MozBoxFlexGroup MozLineClamp msAnimationIterationCount msFlex msZoom msFlexGrow msFlexNegative msFlexOrder msFlexPositive msFlexShrink msGridColumn msGridColumnSpan msGridRow msGridRowSpan WebkitAnimationIterationCount WebkitBoxFlex WebKitBoxFlexGroup WebkitBoxOrdinalGroup WebkitColumnCount WebkitColumns WebkitFlex WebkitFlexGrow WebkitFlexPositive WebkitFlexShrink WebkitLineClamp`.split(` `));function qt(e,t,n){var r=t.indexOf(`--`)===0;n==null||typeof n==`boolean`||n===``?r?e.setProperty(t,``):t===`float`?e.cssFloat=``:e[t]=``:r?e.setProperty(t,n):typeof n!=`number`||n===0||Kt.has(t)?t===`float`?e.cssFloat=n:e[t]=(``+n).trim():e[t]=n+`px`}function Jt(e,t,n){if(t!=null&&typeof t!=`object`)throw Error(i(62));if(e=e.style,n!=null){for(var r in n)!n.hasOwnProperty(r)||t!=null&&t.hasOwnProperty(r)||(r.indexOf(`--`)===0?e.setProperty(r,``):r===`float`?e.cssFloat=``:e[r]=``);for(var a in t)r=t[a],t.hasOwnProperty(a)&&n[a]!==r&&qt(e,a,r)}else for(var o in t)t.hasOwnProperty(o)&&qt(e,o,t[o])}function Yt(e){if(e.indexOf(`-`)===-1)return!1;switch(e){case`annotation-xml`:case`color-profile`:case`font-face`:case`font-face-src`:case`font-face-uri`:case`font-face-format`:case`font-face-name`:case`missing-glyph`:return!1;default:return!0}}var Xt=new Map([[`acceptCharset`,`accept-charset`],[`htmlFor`,`for`],[`httpEquiv`,`http-equiv`],[`crossOrigin`,`crossorigin`],[`accentHeight`,`accent-height`],[`alignmentBaseline`,`alignment-baseline`],[`arabicForm`,`arabic-form`],[`baselineShift`,`baseline-shift`],[`capHeight`,`cap-height`],[`clipPath`,`clip-path`],[`clipRule`,`clip-rule`],[`colorInterpolation`,`color-interpolation`],[`colorInterpolationFilters`,`color-interpolation-filters`],[`colorProfile`,`color-profile`],[`colorRendering`,`color-rendering`],[`dominantBaseline`,`dominant-baseline`],[`enableBackground`,`enable-background`],[`fillOpacity`,`fill-opacity`],[`fillRule`,`fill-rule`],[`floodColor`,`flood-color`],[`floodOpacity`,`flood-opacity`],[`fontFamily`,`font-family`],[`fontSize`,`font-size`],[`fontSizeAdjust`,`font-size-adjust`],[`fontStretch`,`font-stretch`],[`fontStyle`,`font-style`],[`fontVariant`,`font-variant`],[`fontWeight`,`font-weight`],[`glyphName`,`glyph-name`],[`glyphOrientationHorizontal`,`glyph-orientation-horizontal`],[`glyphOrientationVertical`,`glyph-orientation-vertical`],[`horizAdvX`,`horiz-adv-x`],[`horizOriginX`,`horiz-origin-x`],[`imageRendering`,`image-rendering`],[`letterSpacing`,`letter-spacing`],[`lightingColor`,`lighting-color`],[`markerEnd`,`marker-end`],[`markerMid`,`marker-mid`],[`markerStart`,`marker-start`],[`overlinePosition`,`overline-position`],[`overlineThickness`,`overline-thickness`],[`paintOrder`,`paint-order`],[`panose-1`,`panose-1`],[`pointerEvents`,`pointer-events`],[`renderingIntent`,`rendering-intent`],[`shapeRendering`,`shape-rendering`],[`stopColor`,`stop-color`],[`stopOpacity`,`stop-opacity`],[`strikethroughPosition`,`strikethrough-position`],[`strikethroughThickness`,`strikethrough-thickness`],[`strokeDasharray`,`stroke-dasharray`],[`strokeDashoffset`,`stroke-dashoffset`],[`strokeLinecap`,`stroke-linecap`],[`strokeLinejoin`,`stroke-linejoin`],[`strokeMiterlimit`,`stroke-miterlimit`],[`strokeOpacity`,`stroke-opacity`],[`strokeWidth`,`stroke-width`],[`textAnchor`,`text-anchor`],[`textDecoration`,`text-decoration`],[`textRendering`,`text-rendering`],[`transformOrigin`,`transform-origin`],[`underlinePosition`,`underline-position`],[`underlineThickness`,`underline-thickness`],[`unicodeBidi`,`unicode-bidi`],[`unicodeRange`,`unicode-range`],[`unitsPerEm`,`units-per-em`],[`vAlphabetic`,`v-alphabetic`],[`vHanging`,`v-hanging`],[`vIdeographic`,`v-ideographic`],[`vMathematical`,`v-mathematical`],[`vectorEffect`,`vector-effect`],[`vertAdvY`,`vert-adv-y`],[`vertOriginX`,`vert-origin-x`],[`vertOriginY`,`vert-origin-y`],[`wordSpacing`,`word-spacing`],[`writingMode`,`writing-mode`],[`xmlnsXlink`,`xmlns:xlink`],[`xHeight`,`x-height`]]),Zt=/^[\u0000-\u001F ]*j[\r\n\t]*a[\r\n\t]*v[\r\n\t]*a[\r\n\t]*s[\r\n\t]*c[\r\n\t]*r[\r\n\t]*i[\r\n\t]*p[\r\n\t]*t[\r\n\t]*:/i;function Qt(e){return Zt.test(``+e)?`javascript:throw new Error('React has blocked a javascript: URL as a security precaution.')`:e}function $t(){}var en=null;function tn(e){return e=e.target||e.srcElement||window,e.correspondingUseElement&&(e=e.correspondingUseElement),e.nodeType===3?e.parentNode:e}var nn=null,rn=null;function z(e){var t=gt(e);if(t&&(e=t.stateNode)){var n=e[ct]||null;a:switch(e=t.stateNode,t.type){case`input`:if(zt(e,n.value,n.defaultValue,n.defaultValue,n.checked,n.defaultChecked,n.type,n.name),t=n.name,n.type===`radio`&&t!=null){for(n=e;n.parentNode;)n=n.parentNode;for(n=n.querySelectorAll(`input[name="`+Rt(``+t)+`"][type="radio"]`),t=0;t<n.length;t++){var r=n[t];if(r!==e&&r.form===e.form){var a=r[ct]||null;if(!a)throw Error(i(90));zt(r,a.value,a.defaultValue,a.defaultValue,a.checked,a.defaultChecked,a.type,a.name)}}for(t=0;t<n.length;t++)r=n[t],r.form===e.form&&Ft(r)}break a;case`textarea`:Ut(e,n.value,n.defaultValue);break a;case`select`:t=n.value,t!=null&&Ht(e,!!n.multiple,t,!1)}}}var an=!1;function on(e,t,n){if(an)return e(t,n);an=!0;try{return e(t)}finally{if(an=!1,(nn!==null||rn!==null)&&(bu(),nn&&(t=nn,e=rn,rn=nn=null,z(t),e)))for(t=0;t<e.length;t++)z(e[t])}}function sn(e,t){var n=e.stateNode;if(n===null)return null;var r=n[ct]||null;if(r===null)return null;n=r[t];a:switch(t){case`onClick`:case`onClickCapture`:case`onDoubleClick`:case`onDoubleClickCapture`:case`onMouseDown`:case`onMouseDownCapture`:case`onMouseMove`:case`onMouseMoveCapture`:case`onMouseUp`:case`onMouseUpCapture`:case`onMouseEnter`:(r=!r.disabled)||(e=e.type,r=!(e===`button`||e===`input`||e===`select`||e===`textarea`)),e=!r;break a;default:e=!1}if(e)return null;if(n&&typeof n!=`function`)throw Error(i(231,t,typeof n));return n}var B=!(typeof window>`u`||window.document===void 0||window.document.createElement===void 0),cn=!1;if(B)try{var ln={};Object.defineProperty(ln,"passive",{get:function(){cn=!0}}),window.addEventListener(`test`,ln,ln),window.removeEventListener(`test`,ln,ln)}catch{cn=!1}var un=null,V=null,dn=null;function fn(){if(dn)return dn;var e,t=V,n=t.length,r,i=`value`in un?un.value:un.textContent,a=i.length;for(e=0;e<n&&t[e]===i[e];e++);var o=n-e;for(r=1;r<=o&&t[n-r]===i[a-r];r++);return dn=i.slice(e,1<r?1-r:void 0)}function pn(e){var t=e.keyCode;return`charCode`in e?(e=e.charCode,e===0&&t===13&&(e=13)):e=t,e===10&&(e=13),32<=e||e===13?e:0}function mn(){return!0}function hn(){return!1}function gn(e){function t(t,n,r,i,a){for(var o in this._reactName=t,this._targetInst=r,this.type=n,this.nativeEvent=i,this.target=a,this.currentTarget=null,e)e.hasOwnProperty(o)&&(t=e[o],this[o]=t?t(i):i[o]);return this.isDefaultPrevented=(i.defaultPrevented==null?!1===i.returnValue:i.defaultPrevented)?mn:hn,this.isPropagationStopped=hn,this}return h(t.prototype,{preventDefault:function(){this.defaultPrevented=!0;var e=this.nativeEvent;e&&(e.preventDefault?e.preventDefault():typeof e.returnValue!=`unknown`&&(e.returnValue=!1),this.isDefaultPrevented=mn)},stopPropagation:function(){var e=this.nativeEvent;e&&(e.stopPropagation?e.stopPropagation():typeof e.cancelBubble!=`unknown`&&(e.cancelBubble=!0),this.isPropagationStopped=mn)},persist:function(){},isPersistent:mn}),t}var _n={eventPhase:0,bubbles:0,cancelable:0,timeStamp:function(e){return e.timeStamp||Date.now()},defaultPrevented:0,isTrusted:0},vn=gn(_n),yn=h({},_n,{view:0,detail:0}),bn=gn(yn),xn,Sn,Cn,wn=h({},yn,{screenX:0,screenY:0,clientX:0,clientY:0,pageX:0,pageY:0,ctrlKey:0,shiftKey:0,altKey:0,metaKey:0,getModifierState:Fn,button:0,buttons:0,relatedTarget:function(e){return e.relatedTarget===void 0?e.fromElement===e.srcElement?e.toElement:e.fromElement:e.relatedTarget},movementX:function(e){return`movementX`in e?e.movementX:(e!==Cn&&(Cn&&e.type===`mousemove`?(xn=e.screenX-Cn.screenX,Sn=e.screenY-Cn.screenY):Sn=xn=0,Cn=e),xn)},movementY:function(e){return`movementY`in e?e.movementY:Sn}}),Tn=gn(wn),En=gn(h({},wn,{dataTransfer:0})),Dn=gn(h({},yn,{relatedTarget:0})),On=gn(h({},_n,{animationName:0,elapsedTime:0,pseudoElement:0})),kn=gn(h({},_n,{clipboardData:function(e){return`clipboardData`in e?e.clipboardData:window.clipboardData}})),An=gn(h({},_n,{data:0})),jn={Esc:`Escape`,Spacebar:` `,Left:`ArrowLeft`,Up:`ArrowUp`,Right:`ArrowRight`,Down:`ArrowDown`,Del:`Delete`,Win:`OS`,Menu:`ContextMenu`,Apps:`ContextMenu`,Scroll:`ScrollLock`,MozPrintableKey:`Unidentified`},Mn={8:`Backspace`,9:`Tab`,12:`Clear`,13:`Enter`,16:`Shift`,17:`Control`,18:`Alt`,19:`Pause`,20:`CapsLock`,27:`Escape`,32:` `,33:`PageUp`,34:`PageDown`,35:`End`,36:`Home`,37:`ArrowLeft`,38:`ArrowUp`,39:`ArrowRight`,40:`ArrowDown`,45:`Insert`,46:`Delete`,112:`F1`,113:`F2`,114:`F3`,115:`F4`,116:`F5`,117:`F6`,118:`F7`,119:`F8`,120:`F9`,121:`F10`,122:`F11`,123:`F12`,144:`NumLock`,145:`ScrollLock`,224:`Meta`},Nn={Alt:`altKey`,Control:`ctrlKey`,Meta:`metaKey`,Shift:`shiftKey`};function Pn(e){var t=this.nativeEvent;return t.getModifierState?t.getModifierState(e):(e=Nn[e])?!!t[e]:!1}function Fn(){return Pn}var In=gn(h({},yn,{key:function(e){if(e.key){var t=jn[e.key]||e.key;if(t!==`Unidentified`)return t}return e.type===`keypress`?(e=pn(e),e===13?`Enter`:String.fromCharCode(e)):e.type===`keydown`||e.type===`keyup`?Mn[e.keyCode]||`Unidentified`:``},code:0,location:0,ctrlKey:0,shiftKey:0,altKey:0,metaKey:0,repeat:0,locale:0,getModifierState:Fn,charCode:function(e){return e.type===`keypress`?pn(e):0},keyCode:function(e){return e.type===`keydown`||e.type===`keyup`?e.keyCode:0},which:function(e){return e.type===`keypress`?pn(e):e.type===`keydown`||e.type===`keyup`?e.keyCode:0}})),Ln=gn(h({},wn,{pointerId:0,width:0,height:0,pressure:0,tangentialPressure:0,tiltX:0,tiltY:0,twist:0,pointerType:0,isPrimary:0})),Rn=gn(h({},yn,{touches:0,targetTouches:0,changedTouches:0,altKey:0,metaKey:0,ctrlKey:0,shiftKey:0,getModifierState:Fn})),zn=gn(h({},_n,{propertyName:0,elapsedTime:0,pseudoElement:0})),Bn=gn(h({},wn,{deltaX:function(e){return`deltaX`in e?e.deltaX:`wheelDeltaX`in e?-e.wheelDeltaX:0},deltaY:function(e){return`deltaY`in e?e.deltaY:`wheelDeltaY`in e?-e.wheelDeltaY:`wheelDelta`in e?-e.wheelDelta:0},deltaZ:0,deltaMode:0})),Vn=gn(h({},_n,{newState:0,oldState:0})),Hn=[9,13,27,32],Un=B&&`CompositionEvent`in window,Wn=null;B&&`documentMode`in document&&(Wn=document.documentMode);var Gn=B&&`TextEvent`in window&&!Wn,Kn=B&&(!Un||Wn&&8<Wn&&11>=Wn),qn=` `,Jn=!1;function Yn(e,t){switch(e){case`keyup`:return Hn.indexOf(t.keyCode)!==-1;case`keydown`:return t.keyCode!==229;case`keypress`:case`mousedown`:case`focusout`:return!0;default:return!1}}function Xn(e){return e=e.detail,typeof e==`object`&&`data`in e?e.data:null}var Zn=!1;function Qn(e,t){switch(e){case`compositionend`:return Xn(t);case`keypress`:return t.which===32?(Jn=!0,qn):null;case`textInput`:return e=t.data,e===qn&&Jn?null:e;default:return null}}function $n(e,t){if(Zn)return e===`compositionend`||!Un&&Yn(e,t)?(e=fn(),dn=V=un=null,Zn=!1,e):null;switch(e){case`paste`:return null;case`keypress`:if(!(t.ctrlKey||t.altKey||t.metaKey)||t.ctrlKey&&t.altKey){if(t.char&&1<t.char.length)return t.char;if(t.which)return String.fromCharCode(t.which)}return null;case`compositionend`:return Kn&&t.locale!==`ko`?null:t.data;default:return null}}var er={color:!0,date:!0,datetime:!0,"datetime-local":!0,email:!0,month:!0,number:!0,password:!0,range:!0,search:!0,tel:!0,text:!0,time:!0,url:!0,week:!0};function tr(e){var t=e&&e.nodeName&&e.nodeName.toLowerCase();return t===`input`?!!er[e.type]:t===`textarea`}function nr(e,t,n,r){nn?rn?rn.push(r):rn=[r]:nn=r,t=Ed(t,`onChange`),0<t.length&&(n=new vn(`onChange`,`change`,null,n,r),e.push({event:n,listeners:t}))}var rr=null,ir=null;function ar(e){yd(e,0)}function or(e){if(Ft(_t(e)))return e}function sr(e,t){if(e===`change`)return t}var cr=!1;if(B){var lr;if(B){var ur=`oninput`in document;if(!ur){var dr=document.createElement(`div`);dr.setAttribute(`oninput`,`return;`),ur=typeof dr.oninput==`function`}lr=ur}else lr=!1;cr=lr&&(!document.documentMode||9<document.documentMode)}function fr(){rr&&(rr.detachEvent(`onpropertychange`,pr),ir=rr=null)}function pr(e){if(e.propertyName===`value`&&or(ir)){var t=[];nr(t,ir,e,tn(e)),on(ar,t)}}function mr(e,t,n){e===`focusin`?(fr(),rr=t,ir=n,rr.attachEvent(`onpropertychange`,pr)):e===`focusout`&&fr()}function hr(e){if(e===`selectionchange`||e===`keyup`||e===`keydown`)return or(ir)}function gr(e,t){if(e===`click`)return or(t)}function _r(e,t){if(e===`input`||e===`change`)return or(t)}function vr(e,t){return e===t&&(e!==0||1/e==1/t)||e!==e&&t!==t}var yr=typeof Object.is==`function`?Object.is:vr;function br(e,t){if(yr(e,t))return!0;if(typeof e!=`object`||!e||typeof t!=`object`||!t)return!1;var n=Object.keys(e),r=Object.keys(t);if(n.length!==r.length)return!1;for(r=0;r<n.length;r++){var i=n[r];if(!Ce.call(t,i)||!yr(e[i],t[i]))return!1}return!0}function xr(e){for(;e&&e.firstChild;)e=e.firstChild;return e}function Sr(e,t){var n=xr(e);e=0;for(var r;n;){if(n.nodeType===3){if(r=e+n.textContent.length,e<=t&&r>=t)return{node:n,offset:t-e};e=r}a:{for(;n;){if(n.nextSibling){n=n.nextSibling;break a}n=n.parentNode}n=void 0}n=xr(n)}}function Cr(e,t){return e&&t?e===t?!0:e&&e.nodeType===3?!1:t&&t.nodeType===3?Cr(e,t.parentNode):`contains`in e?e.contains(t):e.compareDocumentPosition?!!(e.compareDocumentPosition(t)&16):!1:!1}function wr(e){e=e!=null&&e.ownerDocument!=null&&e.ownerDocument.defaultView!=null?e.ownerDocument.defaultView:window;for(var t=It(e.document);t instanceof e.HTMLIFrameElement;){try{var n=typeof t.contentWindow.location.href==`string`}catch{n=!1}if(n)e=t.contentWindow;else break;t=It(e.document)}return t}function Tr(e){var t=e&&e.nodeName&&e.nodeName.toLowerCase();return t&&(t===`input`&&(e.type===`text`||e.type===`search`||e.type===`tel`||e.type===`url`||e.type===`password`)||t===`textarea`||e.contentEditable===`true`)}var Er=B&&`documentMode`in document&&11>=document.documentMode,Dr=null,Or=null,kr=null,Ar=!1;function jr(e,t,n){var r=n.window===n?n.document:n.nodeType===9?n:n.ownerDocument;Ar||Dr==null||Dr!==It(r)||(r=Dr,`selectionStart`in r&&Tr(r)?r={start:r.selectionStart,end:r.selectionEnd}:(r=(r.ownerDocument&&r.ownerDocument.defaultView||window).getSelection(),r={anchorNode:r.anchorNode,anchorOffset:r.anchorOffset,focusNode:r.focusNode,focusOffset:r.focusOffset}),kr&&br(kr,r)||(kr=r,r=Ed(Or,`onSelect`),0<r.length&&(t=new vn(`onSelect`,`select`,null,t,n),e.push({event:t,listeners:r}),t.target=Dr)))}function Mr(e,t){var n={};return n[e.toLowerCase()]=t.toLowerCase(),n[`Webkit`+e]=`webkit`+t,n[`Moz`+e]=`moz`+t,n}var Nr={animationend:Mr(`Animation`,`AnimationEnd`),animationiteration:Mr(`Animation`,`AnimationIteration`),animationstart:Mr(`Animation`,`AnimationStart`),transitionrun:Mr(`Transition`,`TransitionRun`),transitionstart:Mr(`Transition`,`TransitionStart`),transitioncancel:Mr(`Transition`,`TransitionCancel`),transitionend:Mr(`Transition`,`TransitionEnd`)},Pr={},Fr={};B&&(Fr=document.createElement(`div`).style,`AnimationEvent`in window||(delete Nr.animationend.animation,delete Nr.animationiteration.animation,delete Nr.animationstart.animation),`TransitionEvent`in window||delete Nr.transitionend.transition);function Ir(e){if(Pr[e])return Pr[e];if(!Nr[e])return e;var t=Nr[e],n;for(n in t)if(t.hasOwnProperty(n)&&n in Fr)return Pr[e]=t[n];return e}var Lr=Ir(`animationend`),Rr=Ir(`animationiteration`),zr=Ir(`animationstart`),Br=Ir(`transitionrun`),Vr=Ir(`transitionstart`),Hr=Ir(`transitioncancel`),Ur=Ir(`transitionend`),Wr=new Map,Gr=`abort auxClick beforeToggle cancel canPlay canPlayThrough click close contextMenu copy cut drag dragEnd dragEnter dragExit dragLeave dragOver dragStart drop durationChange emptied encrypted ended error gotPointerCapture input invalid keyDown keyPress keyUp load loadedData loadedMetadata loadStart lostPointerCapture mouseDown mouseMove mouseOut mouseOver mouseUp paste pause play playing pointerCancel pointerDown pointerMove pointerOut pointerOver pointerUp progress rateChange reset resize seeked seeking stalled submit suspend timeUpdate touchCancel touchEnd touchStart volumeChange scroll toggle touchMove waiting wheel`.split(` `);Gr.push(`scrollEnd`);function Kr(e,t){Wr.set(e,t),St(t,[e])}var qr=typeof reportError==`function`?reportError:function(e){if(typeof window==`object`&&typeof window.ErrorEvent==`function`){var t=new window.ErrorEvent(`error`,{bubbles:!0,cancelable:!0,message:typeof e==`object`&&e&&typeof e.message==`string`?String(e.message):String(e),error:e});if(!window.dispatchEvent(t))return}else if(typeof process==`object`&&typeof process.emit==`function`){process.emit(`uncaughtException`,e);return}console.error(e)},Jr=[],Yr=0,Xr=0;function Zr(){for(var e=Yr,t=Xr=Yr=0;t<e;){var n=Jr[t];Jr[t++]=null;var r=Jr[t];Jr[t++]=null;var i=Jr[t];Jr[t++]=null;var a=Jr[t];if(Jr[t++]=null,r!==null&&i!==null){var o=r.pending;o===null?i.next=i:(i.next=o.next,o.next=i),r.pending=i}a!==0&&ti(n,i,a)}}function Qr(e,t,n,r){Jr[Yr++]=e,Jr[Yr++]=t,Jr[Yr++]=n,Jr[Yr++]=r,Xr|=r,e.lanes|=r,e=e.alternate,e!==null&&(e.lanes|=r)}function $r(e,t,n,r){return Qr(e,t,n,r),ni(e)}function ei(e,t){return Qr(e,null,null,t),ni(e)}function ti(e,t,n){e.lanes|=n;var r=e.alternate;r!==null&&(r.lanes|=n);for(var i=!1,a=e.return;a!==null;)a.childLanes|=n,r=a.alternate,r!==null&&(r.childLanes|=n),a.tag===22&&(e=a.stateNode,e===null||e._visibility&1||(i=!0)),e=a,a=a.return;return e.tag===3?(a=e.stateNode,i&&t!==null&&(i=31-Be(n),e=a.hiddenUpdates,r=e[i],r===null?e[i]=[t]:r.push(t),t.lane=n|536870912),a):null}function ni(e){if(50<du)throw du=0,fu=null,Error(i(185));for(var t=e.return;t!==null;)e=t,t=e.return;return e.tag===3?e.stateNode:null}var ri={};function ii(e,t,n,r){this.tag=e,this.key=n,this.sibling=this.child=this.return=this.stateNode=this.type=this.elementType=null,this.index=0,this.refCleanup=this.ref=null,this.pendingProps=t,this.dependencies=this.memoizedState=this.updateQueue=this.memoizedProps=null,this.mode=r,this.subtreeFlags=this.flags=0,this.deletions=null,this.childLanes=this.lanes=0,this.alternate=null}function ai(e,t,n,r){return new ii(e,t,n,r)}function oi(e){return e=e.prototype,!(!e||!e.isReactComponent)}function si(e,t){var n=e.alternate;return n===null?(n=ai(e.tag,t,e.key,e.mode),n.elementType=e.elementType,n.type=e.type,n.stateNode=e.stateNode,n.alternate=e,e.alternate=n):(n.pendingProps=t,n.type=e.type,n.flags=0,n.subtreeFlags=0,n.deletions=null),n.flags=e.flags&65011712,n.childLanes=e.childLanes,n.lanes=e.lanes,n.child=e.child,n.memoizedProps=e.memoizedProps,n.memoizedState=e.memoizedState,n.updateQueue=e.updateQueue,t=e.dependencies,n.dependencies=t===null?null:{lanes:t.lanes,firstContext:t.firstContext},n.sibling=e.sibling,n.index=e.index,n.ref=e.ref,n.refCleanup=e.refCleanup,n}function ci(e,t){e.flags&=65011714;var n=e.alternate;return n===null?(e.childLanes=0,e.lanes=t,e.child=null,e.subtreeFlags=0,e.memoizedProps=null,e.memoizedState=null,e.updateQueue=null,e.dependencies=null,e.stateNode=null):(e.childLanes=n.childLanes,e.lanes=n.lanes,e.child=n.child,e.subtreeFlags=0,e.deletions=null,e.memoizedProps=n.memoizedProps,e.memoizedState=n.memoizedState,e.updateQueue=n.updateQueue,e.type=n.type,t=n.dependencies,e.dependencies=t===null?null:{lanes:t.lanes,firstContext:t.firstContext}),e}function li(e,t,n,r,a,o){var s=0;if(r=e,typeof e==`function`)oi(e)&&(s=1);else if(typeof e==`string`)s=Uf(e,n,ue.current)?26:e===`html`||e===`head`||e===`body`?27:5;else a:switch(e){case ee:return e=ai(31,n,t,a),e.elementType=ee,e.lanes=o,e;case y:return ui(n.children,a,o,t);case b:s=8,a|=24;break;case x:return e=ai(12,n,t,a|2),e.elementType=x,e.lanes=o,e;case T:return e=ai(13,n,t,a),e.elementType=T,e.lanes=o,e;case E:return e=ai(19,n,t,a),e.elementType=E,e.lanes=o,e;default:if(typeof e==`object`&&e)switch(e.$$typeof){case C:s=10;break a;case S:s=9;break a;case w:s=11;break a;case D:s=14;break a;case O:s=16,r=null;break a}s=29,n=Error(i(130,e===null?`null`:typeof e,``)),r=null}return t=ai(s,n,t,a),t.elementType=e,t.type=r,t.lanes=o,t}function ui(e,t,n,r){return e=ai(7,e,r,t),e.lanes=n,e}function di(e,t,n){return e=ai(6,e,null,t),e.lanes=n,e}function fi(e){var t=ai(18,null,null,0);return t.stateNode=e,t}function pi(e,t,n){return t=ai(4,e.children===null?[]:e.children,e.key,t),t.lanes=n,t.stateNode={containerInfo:e.containerInfo,pendingChildren:null,implementation:e.implementation},t}var mi=new WeakMap;function hi(e,t){if(typeof e==`object`&&e){var n=mi.get(e);return n===void 0?(t={value:e,source:t,stack:Se(t)},mi.set(e,t),t):n}return{value:e,source:t,stack:Se(t)}}var gi=[],_i=0,vi=null,yi=0,bi=[],xi=0,Si=null,Ci=1,wi=``;function Ti(e,t){gi[_i++]=yi,gi[_i++]=vi,vi=e,yi=t}function Ei(e,t,n){bi[xi++]=Ci,bi[xi++]=wi,bi[xi++]=Si,Si=e;var r=Ci;e=wi;var i=32-Be(r)-1;r&=~(1<<i),n+=1;var a=32-Be(t)+i;if(30<a){var o=i-i%5;a=(r&(1<<o)-1).toString(32),r>>=o,i-=o,Ci=1<<32-Be(t)+i|n<<i|r,wi=a+e}else Ci=1<<a|n<<i|r,wi=e}function Di(e){e.return!==null&&(Ti(e,1),Ei(e,1,0))}function Oi(e){for(;e===vi;)vi=gi[--_i],gi[_i]=null,yi=gi[--_i],gi[_i]=null;for(;e===Si;)Si=bi[--xi],bi[xi]=null,wi=bi[--xi],bi[xi]=null,Ci=bi[--xi],bi[xi]=null}function ki(e,t){bi[xi++]=Ci,bi[xi++]=wi,bi[xi++]=Si,Ci=t.id,wi=t.overflow,Si=e}var Ai=null,H=null,U=!1,ji=null,Mi=!1,Ni=Error(i(519));function Pi(e){throw Bi(hi(Error(i(418,1<arguments.length&&arguments[1]!==void 0&&arguments[1]?`text`:`HTML`,``)),e)),Ni}function Fi(e){var t=e.stateNode,n=e.type,r=e.memoizedProps;switch(t[st]=e,t[ct]=r,n){case`dialog`:Q(`cancel`,t),Q(`close`,t);break;case`iframe`:case`object`:case`embed`:Q(`load`,t);break;case`video`:case`audio`:for(n=0;n<_d.length;n++)Q(_d[n],t);break;case`source`:Q(`error`,t);break;case`img`:case`image`:case`link`:Q(`error`,t),Q(`load`,t);break;case`details`:Q(`toggle`,t);break;case`input`:Q(`invalid`,t),Bt(t,r.value,r.defaultValue,r.checked,r.defaultChecked,r.type,r.name,!0);break;case`select`:Q(`invalid`,t);break;case`textarea`:Q(`invalid`,t),Wt(t,r.value,r.defaultValue,r.children)}n=r.children,typeof n!=`string`&&typeof n!=`number`&&typeof n!=`bigint`||t.textContent===``+n||!0===r.suppressHydrationWarning||Md(t.textContent,n)?(r.popover!=null&&(Q(`beforetoggle`,t),Q(`toggle`,t)),r.onScroll!=null&&Q(`scroll`,t),r.onScrollEnd!=null&&Q(`scrollend`,t),r.onClick!=null&&(t.onclick=$t),t=!0):t=!1,t||Pi(e,!0)}function Ii(e){for(Ai=e.return;Ai;)switch(Ai.tag){case 5:case 31:case 13:Mi=!1;return;case 27:case 3:Mi=!0;return;default:Ai=Ai.return}}function Li(e){if(e!==Ai)return!1;if(!U)return Ii(e),U=!0,!1;var t=e.tag,n;if((n=t!==3&&t!==27)&&((n=t===5)&&(n=e.type,n=!(n!==`form`&&n!==`button`)||Ud(e.type,e.memoizedProps)),n=!n),n&&H&&Pi(e),Ii(e),t===13){if(e=e.memoizedState,e=e===null?null:e.dehydrated,!e)throw Error(i(317));H=uf(e)}else if(t===31){if(e=e.memoizedState,e=e===null?null:e.dehydrated,!e)throw Error(i(317));H=uf(e)}else t===27?(t=H,Zd(e.type)?(e=lf,lf=null,H=e):H=t):H=Ai?cf(e.stateNode.nextSibling):null;return!0}function Ri(){H=Ai=null,U=!1}function zi(){var e=ji;return e!==null&&(Zl===null?Zl=e:Zl.push.apply(Zl,e),ji=null),e}function Bi(e){ji===null?ji=[e]:ji.push(e)}var Vi=M(null),Hi=null,Ui=null;function Wi(e,t,n){N(Vi,t._currentValue),t._currentValue=n}function Gi(e){e._currentValue=Vi.current,le(Vi)}function Ki(e,t,n){for(;e!==null;){var r=e.alternate;if((e.childLanes&t)===t?r!==null&&(r.childLanes&t)!==t&&(r.childLanes|=t):(e.childLanes|=t,r!==null&&(r.childLanes|=t)),e===n)break;e=e.return}}function qi(e,t,n,r){var a=e.child;for(a!==null&&(a.return=e);a!==null;){var o=a.dependencies;if(o!==null){var s=a.child;o=o.firstContext;a:for(;o!==null;){var c=o;o=a;for(var l=0;l<t.length;l++)if(c.context===t[l]){o.lanes|=n,c=o.alternate,c!==null&&(c.lanes|=n),Ki(o.return,n,e),r||(s=null);break a}o=c.next}}else if(a.tag===18){if(s=a.return,s===null)throw Error(i(341));s.lanes|=n,o=s.alternate,o!==null&&(o.lanes|=n),Ki(s,n,e),s=null}else s=a.child;if(s!==null)s.return=a;else for(s=a;s!==null;){if(s===e){s=null;break}if(a=s.sibling,a!==null){a.return=s.return,s=a;break}s=s.return}a=s}}function Ji(e,t,n,r){e=null;for(var a=t,o=!1;a!==null;){if(!o){if(a.flags&524288)o=!0;else if(a.flags&262144)break}if(a.tag===10){var s=a.alternate;if(s===null)throw Error(i(387));if(s=s.memoizedProps,s!==null){var c=a.type;yr(a.pendingProps.value,s.value)||(e===null?e=[c]:e.push(c))}}else if(a===P.current){if(s=a.alternate,s===null)throw Error(i(387));s.memoizedState.memoizedState!==a.memoizedState.memoizedState&&(e===null?e=[Qf]:e.push(Qf))}a=a.return}e!==null&&qi(t,e,n,r),t.flags|=262144}function Yi(e){for(e=e.firstContext;e!==null;){if(!yr(e.context._currentValue,e.memoizedValue))return!0;e=e.next}return!1}function Xi(e){Hi=e,Ui=null,e=e.dependencies,e!==null&&(e.firstContext=null)}function Zi(e){return $i(Hi,e)}function Qi(e,t){return Hi===null&&Xi(e),$i(e,t)}function $i(e,t){var n=t._currentValue;if(t={context:t,memoizedValue:n,next:null},Ui===null){if(e===null)throw Error(i(308));Ui=t,e.dependencies={lanes:0,firstContext:t},e.flags|=524288}else Ui=Ui.next=t;return n}var ea=typeof AbortController<`u`?AbortController:function(){var e=[],t=this.signal={aborted:!1,addEventListener:function(t,n){e.push(n)}};this.abort=function(){t.aborted=!0,e.forEach(function(e){return e()})}},ta=t.unstable_scheduleCallback,na=t.unstable_NormalPriority,ra={$$typeof:C,Consumer:null,Provider:null,_currentValue:null,_currentValue2:null,_threadCount:0};function ia(){return{controller:new ea,data:new Map,refCount:0}}function aa(e){e.refCount--,e.refCount===0&&ta(na,function(){e.controller.abort()})}var oa=null,sa=0,ca=0,la=null;function ua(e,t){if(oa===null){var n=oa=[];sa=0,ca=dd(),la={status:`pending`,value:void 0,then:function(e){n.push(e)}}}return sa++,t.then(da,da),t}function da(){if(--sa===0&&oa!==null){la!==null&&(la.status=`fulfilled`);var e=oa;oa=null,ca=0,la=null;for(var t=0;t<e.length;t++)(0,e[t])()}}function fa(e,t){var n=[],r={status:`pending`,value:null,reason:null,then:function(e){n.push(e)}};return e.then(function(){r.status=`fulfilled`,r.value=t;for(var e=0;e<n.length;e++)(0,n[e])(t)},function(e){for(r.status=`rejected`,r.reason=e,e=0;e<n.length;e++)(0,n[e])(void 0)}),r}var pa=k.S;k.S=function(e,t){eu=Oe(),typeof t==`object`&&t&&typeof t.then==`function`&&ua(e,t),pa!==null&&pa(e,t)};var ma=M(null);function ha(){var e=ma.current;return e===null?q.pooledCache:e}function ga(e,t){t===null?N(ma,ma.current):N(ma,t.pool)}function _a(){var e=ha();return e===null?null:{parent:ra._currentValue,pool:e}}var va=Error(i(460)),ya=Error(i(474)),ba=Error(i(542)),xa={then:function(){}};function Sa(e){return e=e.status,e===`fulfilled`||e===`rejected`}function Ca(e,t,n){switch(n=e[n],n===void 0?e.push(t):n!==t&&(t.then($t,$t),t=n),t.status){case`fulfilled`:return t.value;case`rejected`:throw e=t.reason,Da(e),e;default:if(typeof t.status==`string`)t.then($t,$t);else{if(e=q,e!==null&&100<e.shellSuspendCounter)throw Error(i(482));e=t,e.status=`pending`,e.then(function(e){if(t.status===`pending`){var n=t;n.status=`fulfilled`,n.value=e}},function(e){if(t.status===`pending`){var n=t;n.status=`rejected`,n.reason=e}})}switch(t.status){case`fulfilled`:return t.value;case`rejected`:throw e=t.reason,Da(e),e}throw Ta=t,va}}function wa(e){try{var t=e._init;return t(e._payload)}catch(e){throw typeof e==`object`&&e&&typeof e.then==`function`?(Ta=e,va):e}}var Ta=null;function Ea(){if(Ta===null)throw Error(i(459));var e=Ta;return Ta=null,e}function Da(e){if(e===va||e===ba)throw Error(i(483))}var Oa=null,ka=0;function Aa(e){var t=ka;return ka+=1,Oa===null&&(Oa=[]),Ca(Oa,e,t)}function ja(e,t){t=t.props.ref,e.ref=t===void 0?null:t}function Ma(e,t){throw t.$$typeof===g?Error(i(525)):(e=Object.prototype.toString.call(t),Error(i(31,e===`[object Object]`?`object with keys {`+Object.keys(t).join(`, `)+`}`:e)))}function Na(e){function t(t,n){if(e){var r=t.deletions;r===null?(t.deletions=[n],t.flags|=16):r.push(n)}}function n(n,r){if(!e)return null;for(;r!==null;)t(n,r),r=r.sibling;return null}function r(e){for(var t=new Map;e!==null;)e.key===null?t.set(e.index,e):t.set(e.key,e),e=e.sibling;return t}function a(e,t){return e=si(e,t),e.index=0,e.sibling=null,e}function o(t,n,r){return t.index=r,e?(r=t.alternate,r===null?(t.flags|=67108866,n):(r=r.index,r<n?(t.flags|=67108866,n):r)):(t.flags|=1048576,n)}function s(t){return e&&t.alternate===null&&(t.flags|=67108866),t}function c(e,t,n,r){return t===null||t.tag!==6?(t=di(n,e.mode,r),t.return=e,t):(t=a(t,n),t.return=e,t)}function l(e,t,n,r){var i=n.type;return i===y?d(e,t,n.props.children,r,n.key):t!==null&&(t.elementType===i||typeof i==`object`&&i&&i.$$typeof===O&&wa(i)===t.type)?(t=a(t,n.props),ja(t,n),t.return=e,t):(t=li(n.type,n.key,n.props,null,e.mode,r),ja(t,n),t.return=e,t)}function u(e,t,n,r){return t===null||t.tag!==4||t.stateNode.containerInfo!==n.containerInfo||t.stateNode.implementation!==n.implementation?(t=pi(n,e.mode,r),t.return=e,t):(t=a(t,n.children||[]),t.return=e,t)}function d(e,t,n,r,i){return t===null||t.tag!==7?(t=ui(n,e.mode,r,i),t.return=e,t):(t=a(t,n),t.return=e,t)}function f(e,t,n){if(typeof t==`string`&&t!==``||typeof t==`number`||typeof t==`bigint`)return t=di(``+t,e.mode,n),t.return=e,t;if(typeof t==`object`&&t){switch(t.$$typeof){case _:return n=li(t.type,t.key,t.props,null,e.mode,n),ja(n,t),n.return=e,n;case v:return t=pi(t,e.mode,n),t.return=e,t;case O:return t=wa(t),f(e,t,n)}if(oe(t)||re(t))return t=ui(t,e.mode,n,null),t.return=e,t;if(typeof t.then==`function`)return f(e,Aa(t),n);if(t.$$typeof===C)return f(e,Qi(e,t),n);Ma(e,t)}return null}function p(e,t,n,r){var i=t===null?null:t.key;if(typeof n==`string`&&n!==``||typeof n==`number`||typeof n==`bigint`)return i===null?c(e,t,``+n,r):null;if(typeof n==`object`&&n){switch(n.$$typeof){case _:return n.key===i?l(e,t,n,r):null;case v:return n.key===i?u(e,t,n,r):null;case O:return n=wa(n),p(e,t,n,r)}if(oe(n)||re(n))return i===null?d(e,t,n,r,null):null;if(typeof n.then==`function`)return p(e,t,Aa(n),r);if(n.$$typeof===C)return p(e,t,Qi(e,n),r);Ma(e,n)}return null}function m(e,t,n,r,i){if(typeof r==`string`&&r!==``||typeof r==`number`||typeof r==`bigint`)return e=e.get(n)||null,c(t,e,``+r,i);if(typeof r==`object`&&r){switch(r.$$typeof){case _:return e=e.get(r.key===null?n:r.key)||null,l(t,e,r,i);case v:return e=e.get(r.key===null?n:r.key)||null,u(t,e,r,i);case O:return r=wa(r),m(e,t,n,r,i)}if(oe(r)||re(r))return e=e.get(n)||null,d(t,e,r,i,null);if(typeof r.then==`function`)return m(e,t,n,Aa(r),i);if(r.$$typeof===C)return m(e,t,n,Qi(t,r),i);Ma(t,r)}return null}function h(i,a,s,c){for(var l=null,u=null,d=a,h=a=0,g=null;d!==null&&h<s.length;h++){d.index>h?(g=d,d=null):g=d.sibling;var _=p(i,d,s[h],c);if(_===null){d===null&&(d=g);break}e&&d&&_.alternate===null&&t(i,d),a=o(_,a,h),u===null?l=_:u.sibling=_,u=_,d=g}if(h===s.length)return n(i,d),U&&Ti(i,h),l;if(d===null){for(;h<s.length;h++)d=f(i,s[h],c),d!==null&&(a=o(d,a,h),u===null?l=d:u.sibling=d,u=d);return U&&Ti(i,h),l}for(d=r(d);h<s.length;h++)g=m(d,i,h,s[h],c),g!==null&&(e&&g.alternate!==null&&d.delete(g.key===null?h:g.key),a=o(g,a,h),u===null?l=g:u.sibling=g,u=g);return e&&d.forEach(function(e){return t(i,e)}),U&&Ti(i,h),l}function g(a,s,c,l){if(c==null)throw Error(i(151));for(var u=null,d=null,h=s,g=s=0,_=null,v=c.next();h!==null&&!v.done;g++,v=c.next()){h.index>g?(_=h,h=null):_=h.sibling;var y=p(a,h,v.value,l);if(y===null){h===null&&(h=_);break}e&&h&&y.alternate===null&&t(a,h),s=o(y,s,g),d===null?u=y:d.sibling=y,d=y,h=_}if(v.done)return n(a,h),U&&Ti(a,g),u;if(h===null){for(;!v.done;g++,v=c.next())v=f(a,v.value,l),v!==null&&(s=o(v,s,g),d===null?u=v:d.sibling=v,d=v);return U&&Ti(a,g),u}for(h=r(h);!v.done;g++,v=c.next())v=m(h,a,g,v.value,l),v!==null&&(e&&v.alternate!==null&&h.delete(v.key===null?g:v.key),s=o(v,s,g),d===null?u=v:d.sibling=v,d=v);return e&&h.forEach(function(e){return t(a,e)}),U&&Ti(a,g),u}function b(e,r,o,c){if(typeof o==`object`&&o&&o.type===y&&o.key===null&&(o=o.props.children),typeof o==`object`&&o){switch(o.$$typeof){case _:a:{for(var l=o.key;r!==null;){if(r.key===l){if(l=o.type,l===y){if(r.tag===7){n(e,r.sibling),c=a(r,o.props.children),c.return=e,e=c;break a}}else if(r.elementType===l||typeof l==`object`&&l&&l.$$typeof===O&&wa(l)===r.type){n(e,r.sibling),c=a(r,o.props),ja(c,o),c.return=e,e=c;break a}n(e,r);break}else t(e,r);r=r.sibling}o.type===y?(c=ui(o.props.children,e.mode,c,o.key),c.return=e,e=c):(c=li(o.type,o.key,o.props,null,e.mode,c),ja(c,o),c.return=e,e=c)}return s(e);case v:a:{for(l=o.key;r!==null;){if(r.key===l)if(r.tag===4&&r.stateNode.containerInfo===o.containerInfo&&r.stateNode.implementation===o.implementation){n(e,r.sibling),c=a(r,o.children||[]),c.return=e,e=c;break a}else{n(e,r);break}else t(e,r);r=r.sibling}c=pi(o,e.mode,c),c.return=e,e=c}return s(e);case O:return o=wa(o),b(e,r,o,c)}if(oe(o))return h(e,r,o,c);if(re(o)){if(l=re(o),typeof l!=`function`)throw Error(i(150));return o=l.call(o),g(e,r,o,c)}if(typeof o.then==`function`)return b(e,r,Aa(o),c);if(o.$$typeof===C)return b(e,r,Qi(e,o),c);Ma(e,o)}return typeof o==`string`&&o!==``||typeof o==`number`||typeof o==`bigint`?(o=``+o,r!==null&&r.tag===6?(n(e,r.sibling),c=a(r,o),c.return=e,e=c):(n(e,r),c=di(o,e.mode,c),c.return=e,e=c),s(e)):n(e,r)}return function(e,t,n,r){try{ka=0;var i=b(e,t,n,r);return Oa=null,i}catch(t){if(t===va||t===ba)throw t;var a=ai(29,t,null,e.mode);return a.lanes=r,a.return=e,a}}}var Pa=Na(!0),Fa=Na(!1),Ia=!1;function La(e){e.updateQueue={baseState:e.memoizedState,firstBaseUpdate:null,lastBaseUpdate:null,shared:{pending:null,lanes:0,hiddenCallbacks:null},callbacks:null}}function Ra(e,t){e=e.updateQueue,t.updateQueue===e&&(t.updateQueue={baseState:e.baseState,firstBaseUpdate:e.firstBaseUpdate,lastBaseUpdate:e.lastBaseUpdate,shared:e.shared,callbacks:null})}function za(e){return{lane:e,tag:0,payload:null,callback:null,next:null}}function Ba(e,t,n){var r=e.updateQueue;if(r===null)return null;if(r=r.shared,K&2){var i=r.pending;return i===null?t.next=t:(t.next=i.next,i.next=t),r.pending=t,t=ni(e),ti(e,null,n),t}return Qr(e,r,t,n),ni(e)}function Va(e,t,n){if(t=t.updateQueue,t!==null&&(t=t.shared,n&4194048)){var r=t.lanes;r&=e.pendingLanes,n|=r,t.lanes=n,et(e,n)}}function Ha(e,t){var n=e.updateQueue,r=e.alternate;if(r!==null&&(r=r.updateQueue,n===r)){var i=null,a=null;if(n=n.firstBaseUpdate,n!==null){do{var o={lane:n.lane,tag:n.tag,payload:n.payload,callback:null,next:null};a===null?i=a=o:a=a.next=o,n=n.next}while(n!==null);a===null?i=a=t:a=a.next=t}else i=a=t;n={baseState:r.baseState,firstBaseUpdate:i,lastBaseUpdate:a,shared:r.shared,callbacks:r.callbacks},e.updateQueue=n;return}e=n.lastBaseUpdate,e===null?n.firstBaseUpdate=t:e.next=t,n.lastBaseUpdate=t}var Ua=!1;function Wa(){if(Ua){var e=la;if(e!==null)throw e}}function Ga(e,t,n,r){Ua=!1;var i=e.updateQueue;Ia=!1;var a=i.firstBaseUpdate,o=i.lastBaseUpdate,s=i.shared.pending;if(s!==null){i.shared.pending=null;var c=s,l=c.next;c.next=null,o===null?a=l:o.next=l,o=c;var u=e.alternate;u!==null&&(u=u.updateQueue,s=u.lastBaseUpdate,s!==o&&(s===null?u.firstBaseUpdate=l:s.next=l,u.lastBaseUpdate=c))}if(a!==null){var d=i.baseState;o=0,u=l=c=null,s=a;do{var f=s.lane&-536870913,p=f!==s.lane;if(p?(Y&f)===f:(r&f)===f){f!==0&&f===ca&&(Ua=!0),u!==null&&(u=u.next={lane:0,tag:s.tag,payload:s.payload,callback:null,next:null});a:{var m=e,g=s;f=t;var _=n;switch(g.tag){case 1:if(m=g.payload,typeof m==`function`){d=m.call(_,d,f);break a}d=m;break a;case 3:m.flags=m.flags&-65537|128;case 0:if(m=g.payload,f=typeof m==`function`?m.call(_,d,f):m,f==null)break a;d=h({},d,f);break a;case 2:Ia=!0}}f=s.callback,f!==null&&(e.flags|=64,p&&(e.flags|=8192),p=i.callbacks,p===null?i.callbacks=[f]:p.push(f))}else p={lane:f,tag:s.tag,payload:s.payload,callback:s.callback,next:null},u===null?(l=u=p,c=d):u=u.next=p,o|=f;if(s=s.next,s===null){if(s=i.shared.pending,s===null)break;p=s,s=p.next,p.next=null,i.lastBaseUpdate=p,i.shared.pending=null}}while(1);u===null&&(c=d),i.baseState=c,i.firstBaseUpdate=l,i.lastBaseUpdate=u,a===null&&(i.shared.lanes=0),Gl|=o,e.lanes=o,e.memoizedState=d}}function Ka(e,t){if(typeof e!=`function`)throw Error(i(191,e));e.call(t)}function qa(e,t){var n=e.callbacks;if(n!==null)for(e.callbacks=null,e=0;e<n.length;e++)Ka(n[e],t)}var Ja=M(null),Ya=M(0);function Xa(e,t){e=Ul,N(Ya,e),N(Ja,t),Ul=e|t.baseLanes}function Za(){N(Ya,Ul),N(Ja,Ja.current)}function Qa(){Ul=Ya.current,le(Ja),le(Ya)}var $a=M(null),eo=null;function to(e){var t=e.alternate;N(oo,oo.current&1),N($a,e),eo===null&&(t===null||Ja.current!==null||t.memoizedState!==null)&&(eo=e)}function no(e){N(oo,oo.current),N($a,e),eo===null&&(eo=e)}function ro(e){e.tag===22?(N(oo,oo.current),N($a,e),eo===null&&(eo=e)):io(e)}function io(){N(oo,oo.current),N($a,$a.current)}function ao(e){le($a),eo===e&&(eo=null),le(oo)}var oo=M(0);function so(e){for(var t=e;t!==null;){if(t.tag===13){var n=t.memoizedState;if(n!==null&&(n=n.dehydrated,n===null||af(n)||of(n)))return t}else if(t.tag===19&&(t.memoizedProps.revealOrder===`forwards`||t.memoizedProps.revealOrder===`backwards`||t.memoizedProps.revealOrder===`unstable_legacy-backwards`||t.memoizedProps.revealOrder===`together`)){if(t.flags&128)return t}else if(t.child!==null){t.child.return=t,t=t.child;continue}if(t===e)break;for(;t.sibling===null;){if(t.return===null||t.return===e)return null;t=t.return}t.sibling.return=t.return,t=t.sibling}return null}var co=0,W=null,G=null,lo=null,uo=!1,fo=!1,po=!1,mo=0,ho=0,go=null,_o=0;function vo(){throw Error(i(321))}function yo(e,t){if(t===null)return!1;for(var n=0;n<t.length&&n<e.length;n++)if(!yr(e[n],t[n]))return!1;return!0}function bo(e,t,n,r,i,a){return co=a,W=t,t.memoizedState=null,t.updateQueue=null,t.lanes=0,k.H=e===null||e.memoizedState===null?Ls:Rs,po=!1,a=n(r,i),po=!1,fo&&(a=So(t,n,r,i)),xo(e),a}function xo(e){k.H=Is;var t=G!==null&&G.next!==null;if(co=0,lo=G=W=null,uo=!1,ho=0,go=null,t)throw Error(i(300));e===null||tc||(e=e.dependencies,e!==null&&Yi(e)&&(tc=!0))}function So(e,t,n,r){W=e;var a=0;do{if(fo&&(go=null),ho=0,fo=!1,25<=a)throw Error(i(301));if(a+=1,lo=G=null,e.updateQueue!=null){var o=e.updateQueue;o.lastEffect=null,o.events=null,o.stores=null,o.memoCache!=null&&(o.memoCache.index=0)}k.H=zs,o=t(n,r)}while(fo);return o}function Co(){var e=k.H,t=e.useState()[0];return t=typeof t.then==`function`?Ao(t):t,e=e.useState()[0],(G===null?null:G.memoizedState)!==e&&(W.flags|=1024),t}function wo(){var e=mo!==0;return mo=0,e}function To(e,t,n){t.updateQueue=e.updateQueue,t.flags&=-2053,e.lanes&=~n}function Eo(e){if(uo){for(e=e.memoizedState;e!==null;){var t=e.queue;t!==null&&(t.pending=null),e=e.next}uo=!1}co=0,lo=G=W=null,fo=!1,ho=mo=0,go=null}function Do(){var e={memoizedState:null,baseState:null,baseQueue:null,queue:null,next:null};return lo===null?W.memoizedState=lo=e:lo=lo.next=e,lo}function Oo(){if(G===null){var e=W.alternate;e=e===null?null:e.memoizedState}else e=G.next;var t=lo===null?W.memoizedState:lo.next;if(t!==null)lo=t,G=e;else{if(e===null)throw W.alternate===null?Error(i(467)):Error(i(310));G=e,e={memoizedState:G.memoizedState,baseState:G.baseState,baseQueue:G.baseQueue,queue:G.queue,next:null},lo===null?W.memoizedState=lo=e:lo=lo.next=e}return lo}function ko(){return{lastEffect:null,events:null,stores:null,memoCache:null}}function Ao(e){var t=ho;return ho+=1,go===null&&(go=[]),e=Ca(go,e,t),t=W,(lo===null?t.memoizedState:lo.next)===null&&(t=t.alternate,k.H=t===null||t.memoizedState===null?Ls:Rs),e}function jo(e){if(typeof e==`object`&&e){if(typeof e.then==`function`)return Ao(e);if(e.$$typeof===C)return Zi(e)}throw Error(i(438,String(e)))}function Mo(e){var t=null,n=W.updateQueue;if(n!==null&&(t=n.memoCache),t==null){var r=W.alternate;r!==null&&(r=r.updateQueue,r!==null&&(r=r.memoCache,r!=null&&(t={data:r.data.map(function(e){return e.slice()}),index:0})))}if(t??={data:[],index:0},n===null&&(n=ko(),W.updateQueue=n),n.memoCache=t,n=t.data[t.index],n===void 0)for(n=t.data[t.index]=Array(e),r=0;r<e;r++)n[r]=te;return t.index++,n}function No(e,t){return typeof t==`function`?t(e):t}function Po(e){return Fo(Oo(),G,e)}function Fo(e,t,n){var r=e.queue;if(r===null)throw Error(i(311));r.lastRenderedReducer=n;var a=e.baseQueue,o=r.pending;if(o!==null){if(a!==null){var s=a.next;a.next=o.next,o.next=s}t.baseQueue=a=o,r.pending=null}if(o=e.baseState,a===null)e.memoizedState=o;else{t=a.next;var c=s=null,l=null,u=t,d=!1;do{var f=u.lane&-536870913;if(f===u.lane?(co&f)===f:(Y&f)===f){var p=u.revertLane;if(p===0)l!==null&&(l=l.next={lane:0,revertLane:0,gesture:null,action:u.action,hasEagerState:u.hasEagerState,eagerState:u.eagerState,next:null}),f===ca&&(d=!0);else if((co&p)===p){u=u.next,p===ca&&(d=!0);continue}else f={lane:0,revertLane:u.revertLane,gesture:null,action:u.action,hasEagerState:u.hasEagerState,eagerState:u.eagerState,next:null},l===null?(c=l=f,s=o):l=l.next=f,W.lanes|=p,Gl|=p;f=u.action,po&&n(o,f),o=u.hasEagerState?u.eagerState:n(o,f)}else p={lane:f,revertLane:u.revertLane,gesture:u.gesture,action:u.action,hasEagerState:u.hasEagerState,eagerState:u.eagerState,next:null},l===null?(c=l=p,s=o):l=l.next=p,W.lanes|=f,Gl|=f;u=u.next}while(u!==null&&u!==t);if(l===null?s=o:l.next=c,!yr(o,e.memoizedState)&&(tc=!0,d&&(n=la,n!==null)))throw n;e.memoizedState=o,e.baseState=s,e.baseQueue=l,r.lastRenderedState=o}return a===null&&(r.lanes=0),[e.memoizedState,r.dispatch]}function Io(e){var t=Oo(),n=t.queue;if(n===null)throw Error(i(311));n.lastRenderedReducer=e;var r=n.dispatch,a=n.pending,o=t.memoizedState;if(a!==null){n.pending=null;var s=a=a.next;do o=e(o,s.action),s=s.next;while(s!==a);yr(o,t.memoizedState)||(tc=!0),t.memoizedState=o,t.baseQueue===null&&(t.baseState=o),n.lastRenderedState=o}return[o,r]}function Lo(e,t,n){var r=W,a=Oo(),o=U;if(o){if(n===void 0)throw Error(i(407));n=n()}else n=t();var s=!yr((G||a).memoizedState,n);if(s&&(a.memoizedState=n,tc=!0),a=a.queue,cs(Bo.bind(null,r,a,e),[e]),a.getSnapshot!==t||s||lo!==null&&lo.memoizedState.tag&1){if(r.flags|=2048,rs(9,{destroy:void 0},zo.bind(null,r,a,n,t),null),q===null)throw Error(i(349));o||co&127||Ro(r,t,n)}return n}function Ro(e,t,n){e.flags|=16384,e={getSnapshot:t,value:n},t=W.updateQueue,t===null?(t=ko(),W.updateQueue=t,t.stores=[e]):(n=t.stores,n===null?t.stores=[e]:n.push(e))}function zo(e,t,n,r){t.value=n,t.getSnapshot=r,Vo(t)&&Ho(e)}function Bo(e,t,n){return n(function(){Vo(t)&&Ho(e)})}function Vo(e){var t=e.getSnapshot;e=e.value;try{var n=t();return!yr(e,n)}catch{return!0}}function Ho(e){var t=ei(e,2);t!==null&&hu(t,e,2)}function Uo(e){var t=Do();if(typeof e==`function`){var n=e;if(e=n(),po){ze(!0);try{n()}finally{ze(!1)}}}return t.memoizedState=t.baseState=e,t.queue={pending:null,lanes:0,dispatch:null,lastRenderedReducer:No,lastRenderedState:e},t}function Wo(e,t,n,r){return e.baseState=n,Fo(e,G,typeof r==`function`?r:No)}function Go(e,t,n,r,a){if(Ns(e))throw Error(i(485));if(e=t.action,e!==null){var o={payload:a,action:e,next:null,isTransition:!0,status:`pending`,value:null,reason:null,listeners:[],then:function(e){o.listeners.push(e)}};k.T===null?o.isTransition=!1:n(!0),r(o),n=t.pending,n===null?(o.next=t.pending=o,Ko(t,o)):(o.next=n.next,t.pending=n.next=o)}}function Ko(e,t){var n=t.action,r=t.payload,i=e.state;if(t.isTransition){var a=k.T,o={};k.T=o;try{var s=n(i,r),c=k.S;c!==null&&c(o,s),qo(e,t,s)}catch(n){Yo(e,t,n)}finally{a!==null&&o.types!==null&&(a.types=o.types),k.T=a}}else try{a=n(i,r),qo(e,t,a)}catch(n){Yo(e,t,n)}}function qo(e,t,n){typeof n==`object`&&n&&typeof n.then==`function`?n.then(function(n){Jo(e,t,n)},function(n){return Yo(e,t,n)}):Jo(e,t,n)}function Jo(e,t,n){t.status=`fulfilled`,t.value=n,Xo(t),e.state=n,t=e.pending,t!==null&&(n=t.next,n===t?e.pending=null:(n=n.next,t.next=n,Ko(e,n)))}function Yo(e,t,n){var r=e.pending;if(e.pending=null,r!==null){r=r.next;do t.status=`rejected`,t.reason=n,Xo(t),t=t.next;while(t!==r)}e.action=null}function Xo(e){e=e.listeners;for(var t=0;t<e.length;t++)(0,e[t])()}function Zo(e,t){return t}function Qo(e,t){if(U){var n=q.formState;if(n!==null){a:{var r=W;if(U){if(H){b:{for(var i=H,a=Mi;i.nodeType!==8;){if(!a){i=null;break b}if(i=cf(i.nextSibling),i===null){i=null;break b}}a=i.data,i=a===`F!`||a===`F`?i:null}if(i){H=cf(i.nextSibling),r=i.data===`F!`;break a}}Pi(r)}r=!1}r&&(t=n[0])}}return n=Do(),n.memoizedState=n.baseState=t,r={pending:null,lanes:0,dispatch:null,lastRenderedReducer:Zo,lastRenderedState:t},n.queue=r,n=As.bind(null,W,r),r.dispatch=n,r=Uo(!1),a=Ms.bind(null,W,!1,r.queue),r=Do(),i={state:t,dispatch:null,action:e,pending:null},r.queue=i,n=Go.bind(null,W,i,a,n),i.dispatch=n,r.memoizedState=e,[t,n,!1]}function $o(e){return es(Oo(),G,e)}function es(e,t,n){if(t=Fo(e,t,Zo)[0],e=Po(No)[0],typeof t==`object`&&t&&typeof t.then==`function`)try{var r=Ao(t)}catch(e){throw e===va?ba:e}else r=t;t=Oo();var i=t.queue,a=i.dispatch;return n!==t.memoizedState&&(W.flags|=2048,rs(9,{destroy:void 0},ts.bind(null,i,n),null)),[r,a,e]}function ts(e,t){e.action=t}function ns(e){var t=Oo(),n=G;if(n!==null)return es(t,n,e);Oo(),t=t.memoizedState,n=Oo();var r=n.queue.dispatch;return n.memoizedState=e,[t,r,!1]}function rs(e,t,n,r){return e={tag:e,create:n,deps:r,inst:t,next:null},t=W.updateQueue,t===null&&(t=ko(),W.updateQueue=t),n=t.lastEffect,n===null?t.lastEffect=e.next=e:(r=n.next,n.next=e,e.next=r,t.lastEffect=e),e}function is(){return Oo().memoizedState}function as(e,t,n,r){var i=Do();W.flags|=e,i.memoizedState=rs(1|t,{destroy:void 0},n,r===void 0?null:r)}function os(e,t,n,r){var i=Oo();r=r===void 0?null:r;var a=i.memoizedState.inst;G!==null&&r!==null&&yo(r,G.memoizedState.deps)?i.memoizedState=rs(t,a,n,r):(W.flags|=e,i.memoizedState=rs(1|t,a,n,r))}function ss(e,t){as(8390656,8,e,t)}function cs(e,t){os(2048,8,e,t)}function ls(e){W.flags|=4;var t=W.updateQueue;if(t===null)t=ko(),W.updateQueue=t,t.events=[e];else{var n=t.events;n===null?t.events=[e]:n.push(e)}}function us(e){var t=Oo().memoizedState;return ls({ref:t,nextImpl:e}),function(){if(K&2)throw Error(i(440));return t.impl.apply(void 0,arguments)}}function ds(e,t){return os(4,2,e,t)}function fs(e,t){return os(4,4,e,t)}function ps(e,t){if(typeof t==`function`){e=e();var n=t(e);return function(){typeof n==`function`?n():t(null)}}if(t!=null)return e=e(),t.current=e,function(){t.current=null}}function ms(e,t,n){n=n==null?null:n.concat([e]),os(4,4,ps.bind(null,t,e),n)}function hs(){}function gs(e,t){var n=Oo();t=t===void 0?null:t;var r=n.memoizedState;return t!==null&&yo(t,r[1])?r[0]:(n.memoizedState=[e,t],e)}function _s(e,t){var n=Oo();t=t===void 0?null:t;var r=n.memoizedState;if(t!==null&&yo(t,r[1]))return r[0];if(r=e(),po){ze(!0);try{e()}finally{ze(!1)}}return n.memoizedState=[r,t],r}function vs(e,t,n){return n===void 0||co&1073741824&&!(Y&261930)?e.memoizedState=t:(e.memoizedState=n,e=mu(),W.lanes|=e,Gl|=e,n)}function ys(e,t,n,r){return yr(n,t)?n:Ja.current===null?!(co&42)||co&1073741824&&!(Y&261930)?(tc=!0,e.memoizedState=n):(e=mu(),W.lanes|=e,Gl|=e,t):(e=vs(e,n,r),yr(e,t)||(tc=!0),e)}function bs(e,t,n,r,i){var a=A.p;A.p=a!==0&&8>a?a:8;var o=k.T,s={};k.T=s,Ms(e,!1,t,n);try{var c=i(),l=k.S;l!==null&&l(s,c),typeof c==`object`&&c&&typeof c.then==`function`?js(e,t,fa(c,r),pu(e)):js(e,t,r,pu(e))}catch(n){js(e,t,{then:function(){},status:`rejected`,reason:n},pu())}finally{A.p=a,o!==null&&s.types!==null&&(o.types=s.types),k.T=o}}function xs(){}function Ss(e,t,n,r){if(e.tag!==5)throw Error(i(476));var a=Cs(e).queue;bs(e,a,t,se,n===null?xs:function(){return ws(e),n(r)})}function Cs(e){var t=e.memoizedState;if(t!==null)return t;t={memoizedState:se,baseState:se,baseQueue:null,queue:{pending:null,lanes:0,dispatch:null,lastRenderedReducer:No,lastRenderedState:se},next:null};var n={};return t.next={memoizedState:n,baseState:n,baseQueue:null,queue:{pending:null,lanes:0,dispatch:null,lastRenderedReducer:No,lastRenderedState:n},next:null},e.memoizedState=t,e=e.alternate,e!==null&&(e.memoizedState=t),t}function ws(e){var t=Cs(e);t.next===null&&(t=e.alternate.memoizedState),js(e,t.next.queue,{},pu())}function Ts(){return Zi(Qf)}function Es(){return Oo().memoizedState}function Ds(){return Oo().memoizedState}function Os(e){for(var t=e.return;t!==null;){switch(t.tag){case 24:case 3:var n=pu();e=za(n);var r=Ba(t,e,n);r!==null&&(hu(r,t,n),Va(r,t,n)),t={cache:ia()},e.payload=t;return}t=t.return}}function ks(e,t,n){var r=pu();n={lane:r,revertLane:0,gesture:null,action:n,hasEagerState:!1,eagerState:null,next:null},Ns(e)?Ps(t,n):(n=$r(e,t,n,r),n!==null&&(hu(n,e,r),Fs(n,t,r)))}function As(e,t,n){js(e,t,n,pu())}function js(e,t,n,r){var i={lane:r,revertLane:0,gesture:null,action:n,hasEagerState:!1,eagerState:null,next:null};if(Ns(e))Ps(t,i);else{var a=e.alternate;if(e.lanes===0&&(a===null||a.lanes===0)&&(a=t.lastRenderedReducer,a!==null))try{var o=t.lastRenderedState,s=a(o,n);if(i.hasEagerState=!0,i.eagerState=s,yr(s,o))return Qr(e,t,i,0),q===null&&Zr(),!1}catch{}if(n=$r(e,t,i,r),n!==null)return hu(n,e,r),Fs(n,t,r),!0}return!1}function Ms(e,t,n,r){if(r={lane:2,revertLane:dd(),gesture:null,action:r,hasEagerState:!1,eagerState:null,next:null},Ns(e)){if(t)throw Error(i(479))}else t=$r(e,n,r,2),t!==null&&hu(t,e,2)}function Ns(e){var t=e.alternate;return e===W||t!==null&&t===W}function Ps(e,t){fo=uo=!0;var n=e.pending;n===null?t.next=t:(t.next=n.next,n.next=t),e.pending=t}function Fs(e,t,n){if(n&4194048){var r=t.lanes;r&=e.pendingLanes,n|=r,t.lanes=n,et(e,n)}}var Is={readContext:Zi,use:jo,useCallback:vo,useContext:vo,useEffect:vo,useImperativeHandle:vo,useLayoutEffect:vo,useInsertionEffect:vo,useMemo:vo,useReducer:vo,useRef:vo,useState:vo,useDebugValue:vo,useDeferredValue:vo,useTransition:vo,useSyncExternalStore:vo,useId:vo,useHostTransitionStatus:vo,useFormState:vo,useActionState:vo,useOptimistic:vo,useMemoCache:vo,useCacheRefresh:vo};Is.useEffectEvent=vo;var Ls={readContext:Zi,use:jo,useCallback:function(e,t){return Do().memoizedState=[e,t===void 0?null:t],e},useContext:Zi,useEffect:ss,useImperativeHandle:function(e,t,n){n=n==null?null:n.concat([e]),as(4194308,4,ps.bind(null,t,e),n)},useLayoutEffect:function(e,t){return as(4194308,4,e,t)},useInsertionEffect:function(e,t){as(4,2,e,t)},useMemo:function(e,t){var n=Do();t=t===void 0?null:t;var r=e();if(po){ze(!0);try{e()}finally{ze(!1)}}return n.memoizedState=[r,t],r},useReducer:function(e,t,n){var r=Do();if(n!==void 0){var i=n(t);if(po){ze(!0);try{n(t)}finally{ze(!1)}}}else i=t;return r.memoizedState=r.baseState=i,e={pending:null,lanes:0,dispatch:null,lastRenderedReducer:e,lastRenderedState:i},r.queue=e,e=e.dispatch=ks.bind(null,W,e),[r.memoizedState,e]},useRef:function(e){var t=Do();return e={current:e},t.memoizedState=e},useState:function(e){e=Uo(e);var t=e.queue,n=As.bind(null,W,t);return t.dispatch=n,[e.memoizedState,n]},useDebugValue:hs,useDeferredValue:function(e,t){return vs(Do(),e,t)},useTransition:function(){var e=Uo(!1);return e=bs.bind(null,W,e.queue,!0,!1),Do().memoizedState=e,[!1,e]},useSyncExternalStore:function(e,t,n){var r=W,a=Do();if(U){if(n===void 0)throw Error(i(407));n=n()}else{if(n=t(),q===null)throw Error(i(349));Y&127||Ro(r,t,n)}a.memoizedState=n;var o={value:n,getSnapshot:t};return a.queue=o,ss(Bo.bind(null,r,o,e),[e]),r.flags|=2048,rs(9,{destroy:void 0},zo.bind(null,r,o,n,t),null),n},useId:function(){var e=Do(),t=q.identifierPrefix;if(U){var n=wi,r=Ci;n=(r&~(1<<32-Be(r)-1)).toString(32)+n,t=`_`+t+`R_`+n,n=mo++,0<n&&(t+=`H`+n.toString(32)),t+=`_`}else n=_o++,t=`_`+t+`r_`+n.toString(32)+`_`;return e.memoizedState=t},useHostTransitionStatus:Ts,useFormState:Qo,useActionState:Qo,useOptimistic:function(e){var t=Do();t.memoizedState=t.baseState=e;var n={pending:null,lanes:0,dispatch:null,lastRenderedReducer:null,lastRenderedState:null};return t.queue=n,t=Ms.bind(null,W,!0,n),n.dispatch=t,[e,t]},useMemoCache:Mo,useCacheRefresh:function(){return Do().memoizedState=Os.bind(null,W)},useEffectEvent:function(e){var t=Do(),n={impl:e};return t.memoizedState=n,function(){if(K&2)throw Error(i(440));return n.impl.apply(void 0,arguments)}}},Rs={readContext:Zi,use:jo,useCallback:gs,useContext:Zi,useEffect:cs,useImperativeHandle:ms,useInsertionEffect:ds,useLayoutEffect:fs,useMemo:_s,useReducer:Po,useRef:is,useState:function(){return Po(No)},useDebugValue:hs,useDeferredValue:function(e,t){return ys(Oo(),G.memoizedState,e,t)},useTransition:function(){var e=Po(No)[0],t=Oo().memoizedState;return[typeof e==`boolean`?e:Ao(e),t]},useSyncExternalStore:Lo,useId:Es,useHostTransitionStatus:Ts,useFormState:$o,useActionState:$o,useOptimistic:function(e,t){return Wo(Oo(),G,e,t)},useMemoCache:Mo,useCacheRefresh:Ds};Rs.useEffectEvent=us;var zs={readContext:Zi,use:jo,useCallback:gs,useContext:Zi,useEffect:cs,useImperativeHandle:ms,useInsertionEffect:ds,useLayoutEffect:fs,useMemo:_s,useReducer:Io,useRef:is,useState:function(){return Io(No)},useDebugValue:hs,useDeferredValue:function(e,t){var n=Oo();return G===null?vs(n,e,t):ys(n,G.memoizedState,e,t)},useTransition:function(){var e=Io(No)[0],t=Oo().memoizedState;return[typeof e==`boolean`?e:Ao(e),t]},useSyncExternalStore:Lo,useId:Es,useHostTransitionStatus:Ts,useFormState:ns,useActionState:ns,useOptimistic:function(e,t){var n=Oo();return G===null?(n.baseState=e,[e,n.queue.dispatch]):Wo(n,G,e,t)},useMemoCache:Mo,useCacheRefresh:Ds};zs.useEffectEvent=us;function Bs(e,t,n,r){t=e.memoizedState,n=n(r,t),n=n==null?t:h({},t,n),e.memoizedState=n,e.lanes===0&&(e.updateQueue.baseState=n)}var Vs={enqueueSetState:function(e,t,n){e=e._reactInternals;var r=pu(),i=za(r);i.payload=t,n!=null&&(i.callback=n),t=Ba(e,i,r),t!==null&&(hu(t,e,r),Va(t,e,r))},enqueueReplaceState:function(e,t,n){e=e._reactInternals;var r=pu(),i=za(r);i.tag=1,i.payload=t,n!=null&&(i.callback=n),t=Ba(e,i,r),t!==null&&(hu(t,e,r),Va(t,e,r))},enqueueForceUpdate:function(e,t){e=e._reactInternals;var n=pu(),r=za(n);r.tag=2,t!=null&&(r.callback=t),t=Ba(e,r,n),t!==null&&(hu(t,e,n),Va(t,e,n))}};function Hs(e,t,n,r,i,a,o){return e=e.stateNode,typeof e.shouldComponentUpdate==`function`?e.shouldComponentUpdate(r,a,o):t.prototype&&t.prototype.isPureReactComponent?!br(n,r)||!br(i,a):!0}function Us(e,t,n,r){e=t.state,typeof t.componentWillReceiveProps==`function`&&t.componentWillReceiveProps(n,r),typeof t.UNSAFE_componentWillReceiveProps==`function`&&t.UNSAFE_componentWillReceiveProps(n,r),t.state!==e&&Vs.enqueueReplaceState(t,t.state,null)}function Ws(e,t){var n=t;if(`ref`in t)for(var r in n={},t)r!==`ref`&&(n[r]=t[r]);if(e=e.defaultProps)for(var i in n===t&&(n=h({},n)),e)n[i]===void 0&&(n[i]=e[i]);return n}function Gs(e){qr(e)}function Ks(e){console.error(e)}function qs(e){qr(e)}function Js(e,t){try{var n=e.onUncaughtError;n(t.value,{componentStack:t.stack})}catch(e){setTimeout(function(){throw e})}}function Ys(e,t,n){try{var r=e.onCaughtError;r(n.value,{componentStack:n.stack,errorBoundary:t.tag===1?t.stateNode:null})}catch(e){setTimeout(function(){throw e})}}function Xs(e,t,n){return n=za(n),n.tag=3,n.payload={element:null},n.callback=function(){Js(e,t)},n}function Zs(e){return e=za(e),e.tag=3,e}function Qs(e,t,n,r){var i=n.type.getDerivedStateFromError;if(typeof i==`function`){var a=r.value;e.payload=function(){return i(a)},e.callback=function(){Ys(t,n,r)}}var o=n.stateNode;o!==null&&typeof o.componentDidCatch==`function`&&(e.callback=function(){Ys(t,n,r),typeof i!=`function`&&(ru===null?ru=new Set([this]):ru.add(this));var e=r.stack;this.componentDidCatch(r.value,{componentStack:e===null?``:e})})}function $s(e,t,n,r,a){if(n.flags|=32768,typeof r==`object`&&r&&typeof r.then==`function`){if(t=n.alternate,t!==null&&Ji(t,n,a,!0),n=$a.current,n!==null){switch(n.tag){case 31:case 13:return eo===null?Du():n.alternate===null&&Wl===0&&(Wl=3),n.flags&=-257,n.flags|=65536,n.lanes=a,r===xa?n.flags|=16384:(t=n.updateQueue,t===null?n.updateQueue=new Set([r]):t.add(r),Gu(e,r,a)),!1;case 22:return n.flags|=65536,r===xa?n.flags|=16384:(t=n.updateQueue,t===null?(t={transitions:null,markerInstances:null,retryQueue:new Set([r])},n.updateQueue=t):(n=t.retryQueue,n===null?t.retryQueue=new Set([r]):n.add(r)),Gu(e,r,a)),!1}throw Error(i(435,n.tag))}return Gu(e,r,a),Du(),!1}if(U)return t=$a.current,t===null?(r!==Ni&&(t=Error(i(423),{cause:r}),Bi(hi(t,n))),e=e.current.alternate,e.flags|=65536,a&=-a,e.lanes|=a,r=hi(r,n),a=Xs(e.stateNode,r,a),Ha(e,a),Wl!==4&&(Wl=2)):(!(t.flags&65536)&&(t.flags|=256),t.flags|=65536,t.lanes=a,r!==Ni&&(e=Error(i(422),{cause:r}),Bi(hi(e,n)))),!1;var o=Error(i(520),{cause:r});if(o=hi(o,n),Xl===null?Xl=[o]:Xl.push(o),Wl!==4&&(Wl=2),t===null)return!0;r=hi(r,n),n=t;do{switch(n.tag){case 3:return n.flags|=65536,e=a&-a,n.lanes|=e,e=Xs(n.stateNode,r,e),Ha(n,e),!1;case 1:if(t=n.type,o=n.stateNode,!(n.flags&128)&&(typeof t.getDerivedStateFromError==`function`||o!==null&&typeof o.componentDidCatch==`function`&&(ru===null||!ru.has(o))))return n.flags|=65536,a&=-a,n.lanes|=a,a=Zs(a),Qs(a,e,n,r),Ha(n,a),!1}n=n.return}while(n!==null);return!1}var ec=Error(i(461)),tc=!1;function nc(e,t,n,r){t.child=e===null?Fa(t,null,n,r):Pa(t,e.child,n,r)}function rc(e,t,n,r,i){n=n.render;var a=t.ref;if(`ref`in r){var o={};for(var s in r)s!==`ref`&&(o[s]=r[s])}else o=r;return Xi(t),r=bo(e,t,n,o,a,i),s=wo(),e!==null&&!tc?(To(e,t,i),Dc(e,t,i)):(U&&s&&Di(t),t.flags|=1,nc(e,t,r,i),t.child)}function ic(e,t,n,r,i){if(e===null){var a=n.type;return typeof a==`function`&&!oi(a)&&a.defaultProps===void 0&&n.compare===null?(t.tag=15,t.type=a,ac(e,t,a,r,i)):(e=li(n.type,null,r,t,t.mode,i),e.ref=t.ref,e.return=t,t.child=e)}if(a=e.child,!Oc(e,i)){var o=a.memoizedProps;if(n=n.compare,n=n===null?br:n,n(o,r)&&e.ref===t.ref)return Dc(e,t,i)}return t.flags|=1,e=si(a,r),e.ref=t.ref,e.return=t,t.child=e}function ac(e,t,n,r,i){if(e!==null){var a=e.memoizedProps;if(br(a,r)&&e.ref===t.ref)if(tc=!1,t.pendingProps=r=a,Oc(e,i))e.flags&131072&&(tc=!0);else return t.lanes=e.lanes,Dc(e,t,i)}return pc(e,t,n,r,i)}function oc(e,t,n,r){var i=r.children,a=e===null?null:e.memoizedState;if(e===null&&t.stateNode===null&&(t.stateNode={_visibility:1,_pendingMarkers:null,_retryCache:null,_transitions:null}),r.mode===`hidden`){if(t.flags&128){if(a=a===null?n:a.baseLanes|n,e!==null){for(r=t.child=e.child,i=0;r!==null;)i=i|r.lanes|r.childLanes,r=r.sibling;r=i&~a}else r=0,t.child=null;return cc(e,t,a,n,r)}if(n&536870912)t.memoizedState={baseLanes:0,cachePool:null},e!==null&&ga(t,a===null?null:a.cachePool),a===null?Za():Xa(t,a),ro(t);else return r=t.lanes=536870912,cc(e,t,a===null?n:a.baseLanes|n,n,r)}else a===null?(e!==null&&ga(t,null),Za(),io(t)):(ga(t,a.cachePool),Xa(t,a),io(t),t.memoizedState=null);return nc(e,t,i,n),t.child}function sc(e,t){return e!==null&&e.tag===22||t.stateNode!==null||(t.stateNode={_visibility:1,_pendingMarkers:null,_retryCache:null,_transitions:null}),t.sibling}function cc(e,t,n,r,i){var a=ha();return a=a===null?null:{parent:ra._currentValue,pool:a},t.memoizedState={baseLanes:n,cachePool:a},e!==null&&ga(t,null),Za(),ro(t),e!==null&&Ji(e,t,r,!0),t.childLanes=i,null}function lc(e,t){return t=Sc({mode:t.mode,children:t.children},e.mode),t.ref=e.ref,e.child=t,t.return=e,t}function uc(e,t,n){return Pa(t,e.child,null,n),e=lc(t,t.pendingProps),e.flags|=2,ao(t),t.memoizedState=null,e}function dc(e,t,n){var r=t.pendingProps,a=(t.flags&128)!=0;if(t.flags&=-129,e===null){if(U){if(r.mode===`hidden`)return e=lc(t,r),t.lanes=536870912,sc(null,e);if(no(t),(e=H)?(e=rf(e,Mi),e=e!==null&&e.data===`&`?e:null,e!==null&&(t.memoizedState={dehydrated:e,treeContext:Si===null?null:{id:Ci,overflow:wi},retryLane:536870912,hydrationErrors:null},n=fi(e),n.return=t,t.child=n,Ai=t,H=null)):e=null,e===null)throw Pi(t);return t.lanes=536870912,null}return lc(t,r)}var o=e.memoizedState;if(o!==null){var s=o.dehydrated;if(no(t),a)if(t.flags&256)t.flags&=-257,t=uc(e,t,n);else if(t.memoizedState!==null)t.child=e.child,t.flags|=128,t=null;else throw Error(i(558));else if(tc||Ji(e,t,n,!1),a=(n&e.childLanes)!==0,tc||a){if(r=q,r!==null&&(s=tt(r,n),s!==0&&s!==o.retryLane))throw o.retryLane=s,ei(e,s),hu(r,e,s),ec;Du(),t=uc(e,t,n)}else e=o.treeContext,H=cf(s.nextSibling),Ai=t,U=!0,ji=null,Mi=!1,e!==null&&ki(t,e),t=lc(t,r),t.flags|=4096;return t}return e=si(e.child,{mode:r.mode,children:r.children}),e.ref=t.ref,t.child=e,e.return=t,e}function fc(e,t){var n=t.ref;if(n===null)e!==null&&e.ref!==null&&(t.flags|=4194816);else{if(typeof n!=`function`&&typeof n!=`object`)throw Error(i(284));(e===null||e.ref!==n)&&(t.flags|=4194816)}}function pc(e,t,n,r,i){return Xi(t),n=bo(e,t,n,r,void 0,i),r=wo(),e!==null&&!tc?(To(e,t,i),Dc(e,t,i)):(U&&r&&Di(t),t.flags|=1,nc(e,t,n,i),t.child)}function mc(e,t,n,r,i,a){return Xi(t),t.updateQueue=null,n=So(t,r,n,i),xo(e),r=wo(),e!==null&&!tc?(To(e,t,a),Dc(e,t,a)):(U&&r&&Di(t),t.flags|=1,nc(e,t,n,a),t.child)}function hc(e,t,n,r,i){if(Xi(t),t.stateNode===null){var a=ri,o=n.contextType;typeof o==`object`&&o&&(a=Zi(o)),a=new n(r,a),t.memoizedState=a.state!==null&&a.state!==void 0?a.state:null,a.updater=Vs,t.stateNode=a,a._reactInternals=t,a=t.stateNode,a.props=r,a.state=t.memoizedState,a.refs={},La(t),o=n.contextType,a.context=typeof o==`object`&&o?Zi(o):ri,a.state=t.memoizedState,o=n.getDerivedStateFromProps,typeof o==`function`&&(Bs(t,n,o,r),a.state=t.memoizedState),typeof n.getDerivedStateFromProps==`function`||typeof a.getSnapshotBeforeUpdate==`function`||typeof a.UNSAFE_componentWillMount!=`function`&&typeof a.componentWillMount!=`function`||(o=a.state,typeof a.componentWillMount==`function`&&a.componentWillMount(),typeof a.UNSAFE_componentWillMount==`function`&&a.UNSAFE_componentWillMount(),o!==a.state&&Vs.enqueueReplaceState(a,a.state,null),Ga(t,r,a,i),Wa(),a.state=t.memoizedState),typeof a.componentDidMount==`function`&&(t.flags|=4194308),r=!0}else if(e===null){a=t.stateNode;var s=t.memoizedProps,c=Ws(n,s);a.props=c;var l=a.context,u=n.contextType;o=ri,typeof u==`object`&&u&&(o=Zi(u));var d=n.getDerivedStateFromProps;u=typeof d==`function`||typeof a.getSnapshotBeforeUpdate==`function`,s=t.pendingProps!==s,u||typeof a.UNSAFE_componentWillReceiveProps!=`function`&&typeof a.componentWillReceiveProps!=`function`||(s||l!==o)&&Us(t,a,r,o),Ia=!1;var f=t.memoizedState;a.state=f,Ga(t,r,a,i),Wa(),l=t.memoizedState,s||f!==l||Ia?(typeof d==`function`&&(Bs(t,n,d,r),l=t.memoizedState),(c=Ia||Hs(t,n,c,r,f,l,o))?(u||typeof a.UNSAFE_componentWillMount!=`function`&&typeof a.componentWillMount!=`function`||(typeof a.componentWillMount==`function`&&a.componentWillMount(),typeof a.UNSAFE_componentWillMount==`function`&&a.UNSAFE_componentWillMount()),typeof a.componentDidMount==`function`&&(t.flags|=4194308)):(typeof a.componentDidMount==`function`&&(t.flags|=4194308),t.memoizedProps=r,t.memoizedState=l),a.props=r,a.state=l,a.context=o,r=c):(typeof a.componentDidMount==`function`&&(t.flags|=4194308),r=!1)}else{a=t.stateNode,Ra(e,t),o=t.memoizedProps,u=Ws(n,o),a.props=u,d=t.pendingProps,f=a.context,l=n.contextType,c=ri,typeof l==`object`&&l&&(c=Zi(l)),s=n.getDerivedStateFromProps,(l=typeof s==`function`||typeof a.getSnapshotBeforeUpdate==`function`)||typeof a.UNSAFE_componentWillReceiveProps!=`function`&&typeof a.componentWillReceiveProps!=`function`||(o!==d||f!==c)&&Us(t,a,r,c),Ia=!1,f=t.memoizedState,a.state=f,Ga(t,r,a,i),Wa();var p=t.memoizedState;o!==d||f!==p||Ia||e!==null&&e.dependencies!==null&&Yi(e.dependencies)?(typeof s==`function`&&(Bs(t,n,s,r),p=t.memoizedState),(u=Ia||Hs(t,n,u,r,f,p,c)||e!==null&&e.dependencies!==null&&Yi(e.dependencies))?(l||typeof a.UNSAFE_componentWillUpdate!=`function`&&typeof a.componentWillUpdate!=`function`||(typeof a.componentWillUpdate==`function`&&a.componentWillUpdate(r,p,c),typeof a.UNSAFE_componentWillUpdate==`function`&&a.UNSAFE_componentWillUpdate(r,p,c)),typeof a.componentDidUpdate==`function`&&(t.flags|=4),typeof a.getSnapshotBeforeUpdate==`function`&&(t.flags|=1024)):(typeof a.componentDidUpdate!=`function`||o===e.memoizedProps&&f===e.memoizedState||(t.flags|=4),typeof a.getSnapshotBeforeUpdate!=`function`||o===e.memoizedProps&&f===e.memoizedState||(t.flags|=1024),t.memoizedProps=r,t.memoizedState=p),a.props=r,a.state=p,a.context=c,r=u):(typeof a.componentDidUpdate!=`function`||o===e.memoizedProps&&f===e.memoizedState||(t.flags|=4),typeof a.getSnapshotBeforeUpdate!=`function`||o===e.memoizedProps&&f===e.memoizedState||(t.flags|=1024),r=!1)}return a=r,fc(e,t),r=(t.flags&128)!=0,a||r?(a=t.stateNode,n=r&&typeof n.getDerivedStateFromError!=`function`?null:a.render(),t.flags|=1,e!==null&&r?(t.child=Pa(t,e.child,null,i),t.child=Pa(t,null,n,i)):nc(e,t,n,i),t.memoizedState=a.state,e=t.child):e=Dc(e,t,i),e}function gc(e,t,n,r){return Ri(),t.flags|=256,nc(e,t,n,r),t.child}var _c={dehydrated:null,treeContext:null,retryLane:0,hydrationErrors:null};function vc(e){return{baseLanes:e,cachePool:_a()}}function yc(e,t,n){return e=e===null?0:e.childLanes&~n,t&&(e|=Jl),e}function bc(e,t,n){var r=t.pendingProps,a=!1,o=(t.flags&128)!=0,s;if((s=o)||(s=e!==null&&e.memoizedState===null?!1:(oo.current&2)!=0),s&&(a=!0,t.flags&=-129),s=(t.flags&32)!=0,t.flags&=-33,e===null){if(U){if(a?to(t):io(t),(e=H)?(e=rf(e,Mi),e=e!==null&&e.data!==`&`?e:null,e!==null&&(t.memoizedState={dehydrated:e,treeContext:Si===null?null:{id:Ci,overflow:wi},retryLane:536870912,hydrationErrors:null},n=fi(e),n.return=t,t.child=n,Ai=t,H=null)):e=null,e===null)throw Pi(t);return of(e)?t.lanes=32:t.lanes=536870912,null}var c=r.children;return r=r.fallback,a?(io(t),a=t.mode,c=Sc({mode:`hidden`,children:c},a),r=ui(r,a,n,null),c.return=t,r.return=t,c.sibling=r,t.child=c,r=t.child,r.memoizedState=vc(n),r.childLanes=yc(e,s,n),t.memoizedState=_c,sc(null,r)):(to(t),xc(t,c))}var l=e.memoizedState;if(l!==null&&(c=l.dehydrated,c!==null)){if(o)t.flags&256?(to(t),t.flags&=-257,t=Cc(e,t,n)):t.memoizedState===null?(io(t),c=r.fallback,a=t.mode,r=Sc({mode:`visible`,children:r.children},a),c=ui(c,a,n,null),c.flags|=2,r.return=t,c.return=t,r.sibling=c,t.child=r,Pa(t,e.child,null,n),r=t.child,r.memoizedState=vc(n),r.childLanes=yc(e,s,n),t.memoizedState=_c,t=sc(null,r)):(io(t),t.child=e.child,t.flags|=128,t=null);else if(to(t),of(c)){if(s=c.nextSibling&&c.nextSibling.dataset,s)var u=s.dgst;s=u,r=Error(i(419)),r.stack=``,r.digest=s,Bi({value:r,source:null,stack:null}),t=Cc(e,t,n)}else if(tc||Ji(e,t,n,!1),s=(n&e.childLanes)!==0,tc||s){if(s=q,s!==null&&(r=tt(s,n),r!==0&&r!==l.retryLane))throw l.retryLane=r,ei(e,r),hu(s,e,r),ec;af(c)||Du(),t=Cc(e,t,n)}else af(c)?(t.flags|=192,t.child=e.child,t=null):(e=l.treeContext,H=cf(c.nextSibling),Ai=t,U=!0,ji=null,Mi=!1,e!==null&&ki(t,e),t=xc(t,r.children),t.flags|=4096);return t}return a?(io(t),c=r.fallback,a=t.mode,l=e.child,u=l.sibling,r=si(l,{mode:`hidden`,children:r.children}),r.subtreeFlags=l.subtreeFlags&65011712,u===null?(c=ui(c,a,n,null),c.flags|=2):c=si(u,c),c.return=t,r.return=t,r.sibling=c,t.child=r,sc(null,r),r=t.child,c=e.child.memoizedState,c===null?c=vc(n):(a=c.cachePool,a===null?a=_a():(l=ra._currentValue,a=a.parent===l?a:{parent:l,pool:l}),c={baseLanes:c.baseLanes|n,cachePool:a}),r.memoizedState=c,r.childLanes=yc(e,s,n),t.memoizedState=_c,sc(e.child,r)):(to(t),n=e.child,e=n.sibling,n=si(n,{mode:`visible`,children:r.children}),n.return=t,n.sibling=null,e!==null&&(s=t.deletions,s===null?(t.deletions=[e],t.flags|=16):s.push(e)),t.child=n,t.memoizedState=null,n)}function xc(e,t){return t=Sc({mode:`visible`,children:t},e.mode),t.return=e,e.child=t}function Sc(e,t){return e=ai(22,e,null,t),e.lanes=0,e}function Cc(e,t,n){return Pa(t,e.child,null,n),e=xc(t,t.pendingProps.children),e.flags|=2,t.memoizedState=null,e}function wc(e,t,n){e.lanes|=t;var r=e.alternate;r!==null&&(r.lanes|=t),Ki(e.return,t,n)}function Tc(e,t,n,r,i,a){var o=e.memoizedState;o===null?e.memoizedState={isBackwards:t,rendering:null,renderingStartTime:0,last:r,tail:n,tailMode:i,treeForkCount:a}:(o.isBackwards=t,o.rendering=null,o.renderingStartTime=0,o.last=r,o.tail=n,o.tailMode=i,o.treeForkCount=a)}function Ec(e,t,n){var r=t.pendingProps,i=r.revealOrder,a=r.tail;r=r.children;var o=oo.current,s=(o&2)!=0;if(s?(o=o&1|2,t.flags|=128):o&=1,N(oo,o),nc(e,t,r,n),r=U?yi:0,!s&&e!==null&&e.flags&128)a:for(e=t.child;e!==null;){if(e.tag===13)e.memoizedState!==null&&wc(e,n,t);else if(e.tag===19)wc(e,n,t);else if(e.child!==null){e.child.return=e,e=e.child;continue}if(e===t)break a;for(;e.sibling===null;){if(e.return===null||e.return===t)break a;e=e.return}e.sibling.return=e.return,e=e.sibling}switch(i){case`forwards`:for(n=t.child,i=null;n!==null;)e=n.alternate,e!==null&&so(e)===null&&(i=n),n=n.sibling;n=i,n===null?(i=t.child,t.child=null):(i=n.sibling,n.sibling=null),Tc(t,!1,i,n,a,r);break;case`backwards`:case`unstable_legacy-backwards`:for(n=null,i=t.child,t.child=null;i!==null;){if(e=i.alternate,e!==null&&so(e)===null){t.child=i;break}e=i.sibling,i.sibling=n,n=i,i=e}Tc(t,!0,n,null,a,r);break;case`together`:Tc(t,!1,null,null,void 0,r);break;default:t.memoizedState=null}return t.child}function Dc(e,t,n){if(e!==null&&(t.dependencies=e.dependencies),Gl|=t.lanes,(n&t.childLanes)===0)if(e!==null){if(Ji(e,t,n,!1),(n&t.childLanes)===0)return null}else return null;if(e!==null&&t.child!==e.child)throw Error(i(153));if(t.child!==null){for(e=t.child,n=si(e,e.pendingProps),t.child=n,n.return=t;e.sibling!==null;)e=e.sibling,n=n.sibling=si(e,e.pendingProps),n.return=t;n.sibling=null}return t.child}function Oc(e,t){return(e.lanes&t)===0?(e=e.dependencies,!!(e!==null&&Yi(e))):!0}function kc(e,t,n){switch(t.tag){case 3:F(t,t.stateNode.containerInfo),Wi(t,ra,e.memoizedState.cache),Ri();break;case 27:case 5:me(t);break;case 4:F(t,t.stateNode.containerInfo);break;case 10:Wi(t,t.type,t.memoizedProps.value);break;case 31:if(t.memoizedState!==null)return t.flags|=128,no(t),null;break;case 13:var r=t.memoizedState;if(r!==null)return r.dehydrated===null?(n&t.child.childLanes)===0?(to(t),e=Dc(e,t,n),e===null?null:e.sibling):bc(e,t,n):(to(t),t.flags|=128,null);to(t);break;case 19:var i=(e.flags&128)!=0;if(r=(n&t.childLanes)!==0,r||=(Ji(e,t,n,!1),(n&t.childLanes)!==0),i){if(r)return Ec(e,t,n);t.flags|=128}if(i=t.memoizedState,i!==null&&(i.rendering=null,i.tail=null,i.lastEffect=null),N(oo,oo.current),r)break;return null;case 22:return t.lanes=0,oc(e,t,n,t.pendingProps);case 24:Wi(t,ra,e.memoizedState.cache)}return Dc(e,t,n)}function Ac(e,t,n){if(e!==null)if(e.memoizedProps!==t.pendingProps)tc=!0;else{if(!Oc(e,n)&&!(t.flags&128))return tc=!1,kc(e,t,n);tc=!!(e.flags&131072)}else tc=!1,U&&t.flags&1048576&&Ei(t,yi,t.index);switch(t.lanes=0,t.tag){case 16:a:{var r=t.pendingProps;if(e=wa(t.elementType),t.type=e,typeof e==`function`)oi(e)?(r=Ws(e,r),t.tag=1,t=hc(null,t,e,r,n)):(t.tag=0,t=pc(null,t,e,r,n));else{if(e!=null){var a=e.$$typeof;if(a===w){t.tag=11,t=rc(null,t,e,r,n);break a}else if(a===D){t.tag=14,t=ic(null,t,e,r,n);break a}}throw t=ae(e)||e,Error(i(306,t,``))}}return t;case 0:return pc(e,t,t.type,t.pendingProps,n);case 1:return r=t.type,a=Ws(r,t.pendingProps),hc(e,t,r,a,n);case 3:a:{if(F(t,t.stateNode.containerInfo),e===null)throw Error(i(387));r=t.pendingProps;var o=t.memoizedState;a=o.element,Ra(e,t),Ga(t,r,null,n);var s=t.memoizedState;if(r=s.cache,Wi(t,ra,r),r!==o.cache&&qi(t,[ra],n,!0),Wa(),r=s.element,o.isDehydrated)if(o={element:r,isDehydrated:!1,cache:s.cache},t.updateQueue.baseState=o,t.memoizedState=o,t.flags&256){t=gc(e,t,r,n);break a}else if(r!==a){a=hi(Error(i(424)),t),Bi(a),t=gc(e,t,r,n);break a}else{switch(e=t.stateNode.containerInfo,e.nodeType){case 9:e=e.body;break;default:e=e.nodeName===`HTML`?e.ownerDocument.body:e}for(H=cf(e.firstChild),Ai=t,U=!0,ji=null,Mi=!0,n=Fa(t,null,r,n),t.child=n;n;)n.flags=n.flags&-3|4096,n=n.sibling}else{if(Ri(),r===a){t=Dc(e,t,n);break a}nc(e,t,r,n)}t=t.child}return t;case 26:return fc(e,t),e===null?(n=kf(t.type,null,t.pendingProps,null))?t.memoizedState=n:U||(n=t.type,e=t.pendingProps,r=Bd(fe.current).createElement(n),r[st]=t,r[ct]=e,Pd(r,n,e),yt(r),t.stateNode=r):t.memoizedState=kf(t.type,e.memoizedProps,t.pendingProps,e.memoizedState),null;case 27:return me(t),e===null&&U&&(r=t.stateNode=ff(t.type,t.pendingProps,fe.current),Ai=t,Mi=!0,a=H,Zd(t.type)?(lf=a,H=cf(r.firstChild)):H=a),nc(e,t,t.pendingProps.children,n),fc(e,t),e===null&&(t.flags|=4194304),t.child;case 5:return e===null&&U&&((a=r=H)&&(r=tf(r,t.type,t.pendingProps,Mi),r===null?a=!1:(t.stateNode=r,Ai=t,H=cf(r.firstChild),Mi=!1,a=!0)),a||Pi(t)),me(t),a=t.type,o=t.pendingProps,s=e===null?null:e.memoizedProps,r=o.children,Ud(a,o)?r=null:s!==null&&Ud(a,s)&&(t.flags|=32),t.memoizedState!==null&&(a=bo(e,t,Co,null,null,n),Qf._currentValue=a),fc(e,t),nc(e,t,r,n),t.child;case 6:return e===null&&U&&((e=n=H)&&(n=nf(n,t.pendingProps,Mi),n===null?e=!1:(t.stateNode=n,Ai=t,H=null,e=!0)),e||Pi(t)),null;case 13:return bc(e,t,n);case 4:return F(t,t.stateNode.containerInfo),r=t.pendingProps,e===null?t.child=Pa(t,null,r,n):nc(e,t,r,n),t.child;case 11:return rc(e,t,t.type,t.pendingProps,n);case 7:return nc(e,t,t.pendingProps,n),t.child;case 8:return nc(e,t,t.pendingProps.children,n),t.child;case 12:return nc(e,t,t.pendingProps.children,n),t.child;case 10:return r=t.pendingProps,Wi(t,t.type,r.value),nc(e,t,r.children,n),t.child;case 9:return a=t.type._context,r=t.pendingProps.children,Xi(t),a=Zi(a),r=r(a),t.flags|=1,nc(e,t,r,n),t.child;case 14:return ic(e,t,t.type,t.pendingProps,n);case 15:return ac(e,t,t.type,t.pendingProps,n);case 19:return Ec(e,t,n);case 31:return dc(e,t,n);case 22:return oc(e,t,n,t.pendingProps);case 24:return Xi(t),r=Zi(ra),e===null?(a=ha(),a===null&&(a=q,o=ia(),a.pooledCache=o,o.refCount++,o!==null&&(a.pooledCacheLanes|=n),a=o),t.memoizedState={parent:r,cache:a},La(t),Wi(t,ra,a)):((e.lanes&n)!==0&&(Ra(e,t),Ga(t,null,null,n),Wa()),a=e.memoizedState,o=t.memoizedState,a.parent===r?(r=o.cache,Wi(t,ra,r),r!==a.cache&&qi(t,[ra],n,!0)):(a={parent:r,cache:r},t.memoizedState=a,t.lanes===0&&(t.memoizedState=t.updateQueue.baseState=a),Wi(t,ra,r))),nc(e,t,t.pendingProps.children,n),t.child;case 29:throw t.pendingProps}throw Error(i(156,t.tag))}function jc(e){e.flags|=4}function Mc(e,t,n,r,i){if((t=(e.mode&32)!=0)&&(t=!1),t){if(e.flags|=16777216,(i&335544128)===i)if(e.stateNode.complete)e.flags|=8192;else if(wu())e.flags|=8192;else throw Ta=xa,ya}else e.flags&=-16777217}function Nc(e,t){if(t.type!==`stylesheet`||t.state.loading&4)e.flags&=-16777217;else if(e.flags|=16777216,!Wf(t))if(wu())e.flags|=8192;else throw Ta=xa,ya}function Pc(e,t){t!==null&&(e.flags|=4),e.flags&16384&&(t=e.tag===22?536870912:Ye(),e.lanes|=t,Yl|=t)}function Fc(e,t){if(!U)switch(e.tailMode){case`hidden`:t=e.tail;for(var n=null;t!==null;)t.alternate!==null&&(n=t),t=t.sibling;n===null?e.tail=null:n.sibling=null;break;case`collapsed`:n=e.tail;for(var r=null;n!==null;)n.alternate!==null&&(r=n),n=n.sibling;r===null?t||e.tail===null?e.tail=null:e.tail.sibling=null:r.sibling=null}}function Ic(e){var t=e.alternate!==null&&e.alternate.child===e.child,n=0,r=0;if(t)for(var i=e.child;i!==null;)n|=i.lanes|i.childLanes,r|=i.subtreeFlags&65011712,r|=i.flags&65011712,i.return=e,i=i.sibling;else for(i=e.child;i!==null;)n|=i.lanes|i.childLanes,r|=i.subtreeFlags,r|=i.flags,i.return=e,i=i.sibling;return e.subtreeFlags|=r,e.childLanes=n,t}function Lc(e,t,n){var r=t.pendingProps;switch(Oi(t),t.tag){case 16:case 15:case 0:case 11:case 7:case 8:case 12:case 9:case 14:return Ic(t),null;case 1:return Ic(t),null;case 3:return n=t.stateNode,r=null,e!==null&&(r=e.memoizedState.cache),t.memoizedState.cache!==r&&(t.flags|=2048),Gi(ra),pe(),n.pendingContext&&(n.context=n.pendingContext,n.pendingContext=null),(e===null||e.child===null)&&(Li(t)?jc(t):e===null||e.memoizedState.isDehydrated&&!(t.flags&256)||(t.flags|=1024,zi())),Ic(t),null;case 26:var a=t.type,o=t.memoizedState;return e===null?(jc(t),o===null?(Ic(t),Mc(t,a,null,r,n)):(Ic(t),Nc(t,o))):o?o===e.memoizedState?(Ic(t),t.flags&=-16777217):(jc(t),Ic(t),Nc(t,o)):(e=e.memoizedProps,e!==r&&jc(t),Ic(t),Mc(t,a,e,r,n)),null;case 27:if(he(t),n=fe.current,a=t.type,e!==null&&t.stateNode!=null)e.memoizedProps!==r&&jc(t);else{if(!r){if(t.stateNode===null)throw Error(i(166));return Ic(t),null}e=ue.current,Li(t)?Fi(t,e):(e=ff(a,r,n),t.stateNode=e,jc(t))}return Ic(t),null;case 5:if(he(t),a=t.type,e!==null&&t.stateNode!=null)e.memoizedProps!==r&&jc(t);else{if(!r){if(t.stateNode===null)throw Error(i(166));return Ic(t),null}if(o=ue.current,Li(t))Fi(t,o);else{var s=Bd(fe.current);switch(o){case 1:o=s.createElementNS(`http://www.w3.org/2000/svg`,a);break;case 2:o=s.createElementNS(`http://www.w3.org/1998/Math/MathML`,a);break;default:switch(a){case`svg`:o=s.createElementNS(`http://www.w3.org/2000/svg`,a);break;case`math`:o=s.createElementNS(`http://www.w3.org/1998/Math/MathML`,a);break;case`script`:o=s.createElement(`div`),o.innerHTML=`<script><\/script>`,o=o.removeChild(o.firstChild);break;case`select`:o=typeof r.is==`string`?s.createElement(`select`,{is:r.is}):s.createElement(`select`),r.multiple?o.multiple=!0:r.size&&(o.size=r.size);break;default:o=typeof r.is==`string`?s.createElement(a,{is:r.is}):s.createElement(a)}}o[st]=t,o[ct]=r;a:for(s=t.child;s!==null;){if(s.tag===5||s.tag===6)o.appendChild(s.stateNode);else if(s.tag!==4&&s.tag!==27&&s.child!==null){s.child.return=s,s=s.child;continue}if(s===t)break a;for(;s.sibling===null;){if(s.return===null||s.return===t)break a;s=s.return}s.sibling.return=s.return,s=s.sibling}t.stateNode=o;a:switch(Pd(o,a,r),a){case`button`:case`input`:case`select`:case`textarea`:r=!!r.autoFocus;break a;case`img`:r=!0;break a;default:r=!1}r&&jc(t)}}return Ic(t),Mc(t,t.type,e===null?null:e.memoizedProps,t.pendingProps,n),null;case 6:if(e&&t.stateNode!=null)e.memoizedProps!==r&&jc(t);else{if(typeof r!=`string`&&t.stateNode===null)throw Error(i(166));if(e=fe.current,Li(t)){if(e=t.stateNode,n=t.memoizedProps,r=null,a=Ai,a!==null)switch(a.tag){case 27:case 5:r=a.memoizedProps}e[st]=t,e=!!(e.nodeValue===n||r!==null&&!0===r.suppressHydrationWarning||Md(e.nodeValue,n)),e||Pi(t,!0)}else e=Bd(e).createTextNode(r),e[st]=t,t.stateNode=e}return Ic(t),null;case 31:if(n=t.memoizedState,e===null||e.memoizedState!==null){if(r=Li(t),n!==null){if(e===null){if(!r)throw Error(i(318));if(e=t.memoizedState,e=e===null?null:e.dehydrated,!e)throw Error(i(557));e[st]=t}else Ri(),!(t.flags&128)&&(t.memoizedState=null),t.flags|=4;Ic(t),e=!1}else n=zi(),e!==null&&e.memoizedState!==null&&(e.memoizedState.hydrationErrors=n),e=!0;if(!e)return t.flags&256?(ao(t),t):(ao(t),null);if(t.flags&128)throw Error(i(558))}return Ic(t),null;case 13:if(r=t.memoizedState,e===null||e.memoizedState!==null&&e.memoizedState.dehydrated!==null){if(a=Li(t),r!==null&&r.dehydrated!==null){if(e===null){if(!a)throw Error(i(318));if(a=t.memoizedState,a=a===null?null:a.dehydrated,!a)throw Error(i(317));a[st]=t}else Ri(),!(t.flags&128)&&(t.memoizedState=null),t.flags|=4;Ic(t),a=!1}else a=zi(),e!==null&&e.memoizedState!==null&&(e.memoizedState.hydrationErrors=a),a=!0;if(!a)return t.flags&256?(ao(t),t):(ao(t),null)}return ao(t),t.flags&128?(t.lanes=n,t):(n=r!==null,e=e!==null&&e.memoizedState!==null,n&&(r=t.child,a=null,r.alternate!==null&&r.alternate.memoizedState!==null&&r.alternate.memoizedState.cachePool!==null&&(a=r.alternate.memoizedState.cachePool.pool),o=null,r.memoizedState!==null&&r.memoizedState.cachePool!==null&&(o=r.memoizedState.cachePool.pool),o!==a&&(r.flags|=2048)),n!==e&&n&&(t.child.flags|=8192),Pc(t,t.updateQueue),Ic(t),null);case 4:return pe(),e===null&&Sd(t.stateNode.containerInfo),Ic(t),null;case 10:return Gi(t.type),Ic(t),null;case 19:if(le(oo),r=t.memoizedState,r===null)return Ic(t),null;if(a=(t.flags&128)!=0,o=r.rendering,o===null)if(a)Fc(r,!1);else{if(Wl!==0||e!==null&&e.flags&128)for(e=t.child;e!==null;){if(o=so(e),o!==null){for(t.flags|=128,Fc(r,!1),e=o.updateQueue,t.updateQueue=e,Pc(t,e),t.subtreeFlags=0,e=n,n=t.child;n!==null;)ci(n,e),n=n.sibling;return N(oo,oo.current&1|2),U&&Ti(t,r.treeForkCount),t.child}e=e.sibling}r.tail!==null&&Oe()>tu&&(t.flags|=128,a=!0,Fc(r,!1),t.lanes=4194304)}else{if(!a)if(e=so(o),e!==null){if(t.flags|=128,a=!0,e=e.updateQueue,t.updateQueue=e,Pc(t,e),Fc(r,!0),r.tail===null&&r.tailMode===`hidden`&&!o.alternate&&!U)return Ic(t),null}else 2*Oe()-r.renderingStartTime>tu&&n!==536870912&&(t.flags|=128,a=!0,Fc(r,!1),t.lanes=4194304);r.isBackwards?(o.sibling=t.child,t.child=o):(e=r.last,e===null?t.child=o:e.sibling=o,r.last=o)}return r.tail===null?(Ic(t),null):(e=r.tail,r.rendering=e,r.tail=e.sibling,r.renderingStartTime=Oe(),e.sibling=null,n=oo.current,N(oo,a?n&1|2:n&1),U&&Ti(t,r.treeForkCount),e);case 22:case 23:return ao(t),Qa(),r=t.memoizedState!==null,e===null?r&&(t.flags|=8192):e.memoizedState!==null!==r&&(t.flags|=8192),r?n&536870912&&!(t.flags&128)&&(Ic(t),t.subtreeFlags&6&&(t.flags|=8192)):Ic(t),n=t.updateQueue,n!==null&&Pc(t,n.retryQueue),n=null,e!==null&&e.memoizedState!==null&&e.memoizedState.cachePool!==null&&(n=e.memoizedState.cachePool.pool),r=null,t.memoizedState!==null&&t.memoizedState.cachePool!==null&&(r=t.memoizedState.cachePool.pool),r!==n&&(t.flags|=2048),e!==null&&le(ma),null;case 24:return n=null,e!==null&&(n=e.memoizedState.cache),t.memoizedState.cache!==n&&(t.flags|=2048),Gi(ra),Ic(t),null;case 25:return null;case 30:return null}throw Error(i(156,t.tag))}function Rc(e,t){switch(Oi(t),t.tag){case 1:return e=t.flags,e&65536?(t.flags=e&-65537|128,t):null;case 3:return Gi(ra),pe(),e=t.flags,e&65536&&!(e&128)?(t.flags=e&-65537|128,t):null;case 26:case 27:case 5:return he(t),null;case 31:if(t.memoizedState!==null){if(ao(t),t.alternate===null)throw Error(i(340));Ri()}return e=t.flags,e&65536?(t.flags=e&-65537|128,t):null;case 13:if(ao(t),e=t.memoizedState,e!==null&&e.dehydrated!==null){if(t.alternate===null)throw Error(i(340));Ri()}return e=t.flags,e&65536?(t.flags=e&-65537|128,t):null;case 19:return le(oo),null;case 4:return pe(),null;case 10:return Gi(t.type),null;case 22:case 23:return ao(t),Qa(),e!==null&&le(ma),e=t.flags,e&65536?(t.flags=e&-65537|128,t):null;case 24:return Gi(ra),null;case 25:return null;default:return null}}function zc(e,t){switch(Oi(t),t.tag){case 3:Gi(ra),pe();break;case 26:case 27:case 5:he(t);break;case 4:pe();break;case 31:t.memoizedState!==null&&ao(t);break;case 13:ao(t);break;case 19:le(oo);break;case 10:Gi(t.type);break;case 22:case 23:ao(t),Qa(),e!==null&&le(ma);break;case 24:Gi(ra)}}function Bc(e,t){try{var n=t.updateQueue,r=n===null?null:n.lastEffect;if(r!==null){var i=r.next;n=i;do{if((n.tag&e)===e){r=void 0;var a=n.create,o=n.inst;r=a(),o.destroy=r}n=n.next}while(n!==i)}}catch(e){Z(t,t.return,e)}}function Vc(e,t,n){try{var r=t.updateQueue,i=r===null?null:r.lastEffect;if(i!==null){var a=i.next;r=a;do{if((r.tag&e)===e){var o=r.inst,s=o.destroy;if(s!==void 0){o.destroy=void 0,i=t;var c=n,l=s;try{l()}catch(e){Z(i,c,e)}}}r=r.next}while(r!==a)}}catch(e){Z(t,t.return,e)}}function Hc(e){var t=e.updateQueue;if(t!==null){var n=e.stateNode;try{qa(t,n)}catch(t){Z(e,e.return,t)}}}function Uc(e,t,n){n.props=Ws(e.type,e.memoizedProps),n.state=e.memoizedState;try{n.componentWillUnmount()}catch(n){Z(e,t,n)}}function Wc(e,t){try{var n=e.ref;if(n!==null){switch(e.tag){case 26:case 27:case 5:var r=e.stateNode;break;case 30:r=e.stateNode;break;default:r=e.stateNode}typeof n==`function`?e.refCleanup=n(r):n.current=r}}catch(n){Z(e,t,n)}}function Gc(e,t){var n=e.ref,r=e.refCleanup;if(n!==null)if(typeof r==`function`)try{r()}catch(n){Z(e,t,n)}finally{e.refCleanup=null,e=e.alternate,e!=null&&(e.refCleanup=null)}else if(typeof n==`function`)try{n(null)}catch(n){Z(e,t,n)}else n.current=null}function Kc(e){var t=e.type,n=e.memoizedProps,r=e.stateNode;try{a:switch(t){case`button`:case`input`:case`select`:case`textarea`:n.autoFocus&&r.focus();break a;case`img`:n.src?r.src=n.src:n.srcSet&&(r.srcset=n.srcSet)}}catch(t){Z(e,e.return,t)}}function qc(e,t,n){try{var r=e.stateNode;Fd(r,e.type,n,t),r[ct]=t}catch(t){Z(e,e.return,t)}}function Jc(e){return e.tag===5||e.tag===3||e.tag===26||e.tag===27&&Zd(e.type)||e.tag===4}function Yc(e){a:for(;;){for(;e.sibling===null;){if(e.return===null||Jc(e.return))return null;e=e.return}for(e.sibling.return=e.return,e=e.sibling;e.tag!==5&&e.tag!==6&&e.tag!==18;){if(e.tag===27&&Zd(e.type)||e.flags&2||e.child===null||e.tag===4)continue a;e.child.return=e,e=e.child}if(!(e.flags&2))return e.stateNode}}function Xc(e,t,n){var r=e.tag;if(r===5||r===6)e=e.stateNode,t?(n.nodeType===9?n.body:n.nodeName===`HTML`?n.ownerDocument.body:n).insertBefore(e,t):(t=n.nodeType===9?n.body:n.nodeName===`HTML`?n.ownerDocument.body:n,t.appendChild(e),n=n._reactRootContainer,n!=null||t.onclick!==null||(t.onclick=$t));else if(r!==4&&(r===27&&Zd(e.type)&&(n=e.stateNode,t=null),e=e.child,e!==null))for(Xc(e,t,n),e=e.sibling;e!==null;)Xc(e,t,n),e=e.sibling}function Zc(e,t,n){var r=e.tag;if(r===5||r===6)e=e.stateNode,t?n.insertBefore(e,t):n.appendChild(e);else if(r!==4&&(r===27&&Zd(e.type)&&(n=e.stateNode),e=e.child,e!==null))for(Zc(e,t,n),e=e.sibling;e!==null;)Zc(e,t,n),e=e.sibling}function Qc(e){var t=e.stateNode,n=e.memoizedProps;try{for(var r=e.type,i=t.attributes;i.length;)t.removeAttributeNode(i[0]);Pd(t,r,n),t[st]=e,t[ct]=n}catch(t){Z(e,e.return,t)}}var $c=!1,el=!1,tl=!1,nl=typeof WeakSet==`function`?WeakSet:Set,rl=null;function il(e,t){if(e=e.containerInfo,Rd=sp,e=wr(e),Tr(e)){if(`selectionStart`in e)var n={start:e.selectionStart,end:e.selectionEnd};else a:{n=(n=e.ownerDocument)&&n.defaultView||window;var r=n.getSelection&&n.getSelection();if(r&&r.rangeCount!==0){n=r.anchorNode;var a=r.anchorOffset,o=r.focusNode;r=r.focusOffset;try{n.nodeType,o.nodeType}catch{n=null;break a}var s=0,c=-1,l=-1,u=0,d=0,f=e,p=null;b:for(;;){for(var m;f!==n||a!==0&&f.nodeType!==3||(c=s+a),f!==o||r!==0&&f.nodeType!==3||(l=s+r),f.nodeType===3&&(s+=f.nodeValue.length),(m=f.firstChild)!==null;)p=f,f=m;for(;;){if(f===e)break b;if(p===n&&++u===a&&(c=s),p===o&&++d===r&&(l=s),(m=f.nextSibling)!==null)break;f=p,p=f.parentNode}f=m}n=c===-1||l===-1?null:{start:c,end:l}}else n=null}n||={start:0,end:0}}else n=null;for(zd={focusedElem:e,selectionRange:n},sp=!1,rl=t;rl!==null;)if(t=rl,e=t.child,t.subtreeFlags&1028&&e!==null)e.return=t,rl=e;else for(;rl!==null;){switch(t=rl,o=t.alternate,e=t.flags,t.tag){case 0:if(e&4&&(e=t.updateQueue,e=e===null?null:e.events,e!==null))for(n=0;n<e.length;n++)a=e[n],a.ref.impl=a.nextImpl;break;case 11:case 15:break;case 1:if(e&1024&&o!==null){e=void 0,n=t,a=o.memoizedProps,o=o.memoizedState,r=n.stateNode;try{var h=Ws(n.type,a);e=r.getSnapshotBeforeUpdate(h,o),r.__reactInternalSnapshotBeforeUpdate=e}catch(e){Z(n,n.return,e)}}break;case 3:if(e&1024){if(e=t.stateNode.containerInfo,n=e.nodeType,n===9)ef(e);else if(n===1)switch(e.nodeName){case`HEAD`:case`HTML`:case`BODY`:ef(e);break;default:e.textContent=``}}break;case 5:case 26:case 27:case 6:case 4:case 17:break;default:if(e&1024)throw Error(i(163))}if(e=t.sibling,e!==null){e.return=t.return,rl=e;break}rl=t.return}}function al(e,t,n){var r=n.flags;switch(n.tag){case 0:case 11:case 15:bl(e,n),r&4&&Bc(5,n);break;case 1:if(bl(e,n),r&4)if(e=n.stateNode,t===null)try{e.componentDidMount()}catch(e){Z(n,n.return,e)}else{var i=Ws(n.type,t.memoizedProps);t=t.memoizedState;try{e.componentDidUpdate(i,t,e.__reactInternalSnapshotBeforeUpdate)}catch(e){Z(n,n.return,e)}}r&64&&Hc(n),r&512&&Wc(n,n.return);break;case 3:if(bl(e,n),r&64&&(e=n.updateQueue,e!==null)){if(t=null,n.child!==null)switch(n.child.tag){case 27:case 5:t=n.child.stateNode;break;case 1:t=n.child.stateNode}try{qa(e,t)}catch(e){Z(n,n.return,e)}}break;case 27:t===null&&r&4&&Qc(n);case 26:case 5:bl(e,n),t===null&&r&4&&Kc(n),r&512&&Wc(n,n.return);break;case 12:bl(e,n);break;case 31:bl(e,n),r&4&&dl(e,n);break;case 13:bl(e,n),r&4&&fl(e,n),r&64&&(e=n.memoizedState,e!==null&&(e=e.dehydrated,e!==null&&(n=Ju.bind(null,n),sf(e,n))));break;case 22:if(r=n.memoizedState!==null||$c,!r){t=t!==null&&t.memoizedState!==null||el,i=$c;var a=el;$c=r,(el=t)&&!a?Sl(e,n,(n.subtreeFlags&8772)!=0):bl(e,n),$c=i,el=a}break;case 30:break;default:bl(e,n)}}function ol(e){var t=e.alternate;t!==null&&(e.alternate=null,ol(t)),e.child=null,e.deletions=null,e.sibling=null,e.tag===5&&(t=e.stateNode,t!==null&&ht(t)),e.stateNode=null,e.return=null,e.dependencies=null,e.memoizedProps=null,e.memoizedState=null,e.pendingProps=null,e.stateNode=null,e.updateQueue=null}var sl=null,cl=!1;function ll(e,t,n){for(n=n.child;n!==null;)ul(e,t,n),n=n.sibling}function ul(e,t,n){if(Re&&typeof Re.onCommitFiberUnmount==`function`)try{Re.onCommitFiberUnmount(Le,n)}catch{}switch(n.tag){case 26:el||Gc(n,t),ll(e,t,n),n.memoizedState?n.memoizedState.count--:n.stateNode&&(n=n.stateNode,n.parentNode.removeChild(n));break;case 27:el||Gc(n,t);var r=sl,i=cl;Zd(n.type)&&(sl=n.stateNode,cl=!1),ll(e,t,n),pf(n.stateNode),sl=r,cl=i;break;case 5:el||Gc(n,t);case 6:if(r=sl,i=cl,sl=null,ll(e,t,n),sl=r,cl=i,sl!==null)if(cl)try{(sl.nodeType===9?sl.body:sl.nodeName===`HTML`?sl.ownerDocument.body:sl).removeChild(n.stateNode)}catch(e){Z(n,t,e)}else try{sl.removeChild(n.stateNode)}catch(e){Z(n,t,e)}break;case 18:sl!==null&&(cl?(e=sl,Qd(e.nodeType===9?e.body:e.nodeName===`HTML`?e.ownerDocument.body:e,n.stateNode),Np(e)):Qd(sl,n.stateNode));break;case 4:r=sl,i=cl,sl=n.stateNode.containerInfo,cl=!0,ll(e,t,n),sl=r,cl=i;break;case 0:case 11:case 14:case 15:Vc(2,n,t),el||Vc(4,n,t),ll(e,t,n);break;case 1:el||(Gc(n,t),r=n.stateNode,typeof r.componentWillUnmount==`function`&&Uc(n,t,r)),ll(e,t,n);break;case 21:ll(e,t,n);break;case 22:el=(r=el)||n.memoizedState!==null,ll(e,t,n),el=r;break;default:ll(e,t,n)}}function dl(e,t){if(t.memoizedState===null&&(e=t.alternate,e!==null&&(e=e.memoizedState,e!==null))){e=e.dehydrated;try{Np(e)}catch(e){Z(t,t.return,e)}}}function fl(e,t){if(t.memoizedState===null&&(e=t.alternate,e!==null&&(e=e.memoizedState,e!==null&&(e=e.dehydrated,e!==null))))try{Np(e)}catch(e){Z(t,t.return,e)}}function pl(e){switch(e.tag){case 31:case 13:case 19:var t=e.stateNode;return t===null&&(t=e.stateNode=new nl),t;case 22:return e=e.stateNode,t=e._retryCache,t===null&&(t=e._retryCache=new nl),t;default:throw Error(i(435,e.tag))}}function ml(e,t){var n=pl(e);t.forEach(function(t){if(!n.has(t)){n.add(t);var r=Yu.bind(null,e,t);t.then(r,r)}})}function hl(e,t){var n=t.deletions;if(n!==null)for(var r=0;r<n.length;r++){var a=n[r],o=e,s=t,c=s;a:for(;c!==null;){switch(c.tag){case 27:if(Zd(c.type)){sl=c.stateNode,cl=!1;break a}break;case 5:sl=c.stateNode,cl=!1;break a;case 3:case 4:sl=c.stateNode.containerInfo,cl=!0;break a}c=c.return}if(sl===null)throw Error(i(160));ul(o,s,a),sl=null,cl=!1,o=a.alternate,o!==null&&(o.return=null),a.return=null}if(t.subtreeFlags&13886)for(t=t.child;t!==null;)_l(t,e),t=t.sibling}var gl=null;function _l(e,t){var n=e.alternate,r=e.flags;switch(e.tag){case 0:case 11:case 14:case 15:hl(t,e),vl(e),r&4&&(Vc(3,e,e.return),Bc(3,e),Vc(5,e,e.return));break;case 1:hl(t,e),vl(e),r&512&&(el||n===null||Gc(n,n.return)),r&64&&$c&&(e=e.updateQueue,e!==null&&(r=e.callbacks,r!==null&&(n=e.shared.hiddenCallbacks,e.shared.hiddenCallbacks=n===null?r:n.concat(r))));break;case 26:var a=gl;if(hl(t,e),vl(e),r&512&&(el||n===null||Gc(n,n.return)),r&4){var o=n===null?null:n.memoizedState;if(r=e.memoizedState,n===null)if(r===null)if(e.stateNode===null){a:{r=e.type,n=e.memoizedProps,a=a.ownerDocument||a;b:switch(r){case`title`:o=a.getElementsByTagName(`title`)[0],(!o||o[mt]||o[st]||o.namespaceURI===`http://www.w3.org/2000/svg`||o.hasAttribute(`itemprop`))&&(o=a.createElement(r),a.head.insertBefore(o,a.querySelector(`head > title`))),Pd(o,r,n),o[st]=e,yt(o),r=o;break a;case`link`:var s=Vf(`link`,`href`,a).get(r+(n.href||``));if(s){for(var c=0;c<s.length;c++)if(o=s[c],o.getAttribute(`href`)===(n.href==null||n.href===``?null:n.href)&&o.getAttribute(`rel`)===(n.rel==null?null:n.rel)&&o.getAttribute(`title`)===(n.title==null?null:n.title)&&o.getAttribute(`crossorigin`)===(n.crossOrigin==null?null:n.crossOrigin)){s.splice(c,1);break b}}o=a.createElement(r),Pd(o,r,n),a.head.appendChild(o);break;case`meta`:if(s=Vf(`meta`,`content`,a).get(r+(n.content||``))){for(c=0;c<s.length;c++)if(o=s[c],o.getAttribute(`content`)===(n.content==null?null:``+n.content)&&o.getAttribute(`name`)===(n.name==null?null:n.name)&&o.getAttribute(`property`)===(n.property==null?null:n.property)&&o.getAttribute(`http-equiv`)===(n.httpEquiv==null?null:n.httpEquiv)&&o.getAttribute(`charset`)===(n.charSet==null?null:n.charSet)){s.splice(c,1);break b}}o=a.createElement(r),Pd(o,r,n),a.head.appendChild(o);break;default:throw Error(i(468,r))}o[st]=e,yt(o),r=o}e.stateNode=r}else Hf(a,e.type,e.stateNode);else e.stateNode=If(a,r,e.memoizedProps);else o===r?r===null&&e.stateNode!==null&&qc(e,e.memoizedProps,n.memoizedProps):(o===null?n.stateNode!==null&&(n=n.stateNode,n.parentNode.removeChild(n)):o.count--,r===null?Hf(a,e.type,e.stateNode):If(a,r,e.memoizedProps))}break;case 27:hl(t,e),vl(e),r&512&&(el||n===null||Gc(n,n.return)),n!==null&&r&4&&qc(e,e.memoizedProps,n.memoizedProps);break;case 5:if(hl(t,e),vl(e),r&512&&(el||n===null||Gc(n,n.return)),e.flags&32){a=e.stateNode;try{Gt(a,``)}catch(t){Z(e,e.return,t)}}r&4&&e.stateNode!=null&&(a=e.memoizedProps,qc(e,a,n===null?a:n.memoizedProps)),r&1024&&(tl=!0);break;case 6:if(hl(t,e),vl(e),r&4){if(e.stateNode===null)throw Error(i(162));r=e.memoizedProps,n=e.stateNode;try{n.nodeValue=r}catch(t){Z(e,e.return,t)}}break;case 3:if(Bf=null,a=gl,gl=gf(t.containerInfo),hl(t,e),gl=a,vl(e),r&4&&n!==null&&n.memoizedState.isDehydrated)try{Np(t.containerInfo)}catch(t){Z(e,e.return,t)}tl&&(tl=!1,yl(e));break;case 4:r=gl,gl=gf(e.stateNode.containerInfo),hl(t,e),vl(e),gl=r;break;case 12:hl(t,e),vl(e);break;case 31:hl(t,e),vl(e),r&4&&(r=e.updateQueue,r!==null&&(e.updateQueue=null,ml(e,r)));break;case 13:hl(t,e),vl(e),e.child.flags&8192&&e.memoizedState!==null!=(n!==null&&n.memoizedState!==null)&&($l=Oe()),r&4&&(r=e.updateQueue,r!==null&&(e.updateQueue=null,ml(e,r)));break;case 22:a=e.memoizedState!==null;var l=n!==null&&n.memoizedState!==null,u=$c,d=el;if($c=u||a,el=d||l,hl(t,e),el=d,$c=u,vl(e),r&8192)a:for(t=e.stateNode,t._visibility=a?t._visibility&-2:t._visibility|1,a&&(n===null||l||$c||el||xl(e)),n=null,t=e;;){if(t.tag===5||t.tag===26){if(n===null){l=n=t;try{if(o=l.stateNode,a)s=o.style,typeof s.setProperty==`function`?s.setProperty(`display`,`none`,`important`):s.display=`none`;else{c=l.stateNode;var f=l.memoizedProps.style,p=f!=null&&f.hasOwnProperty(`display`)?f.display:null;c.style.display=p==null||typeof p==`boolean`?``:(``+p).trim()}}catch(e){Z(l,l.return,e)}}}else if(t.tag===6){if(n===null){l=t;try{l.stateNode.nodeValue=a?``:l.memoizedProps}catch(e){Z(l,l.return,e)}}}else if(t.tag===18){if(n===null){l=t;try{var m=l.stateNode;a?$d(m,!0):$d(l.stateNode,!1)}catch(e){Z(l,l.return,e)}}}else if((t.tag!==22&&t.tag!==23||t.memoizedState===null||t===e)&&t.child!==null){t.child.return=t,t=t.child;continue}if(t===e)break a;for(;t.sibling===null;){if(t.return===null||t.return===e)break a;n===t&&(n=null),t=t.return}n===t&&(n=null),t.sibling.return=t.return,t=t.sibling}r&4&&(r=e.updateQueue,r!==null&&(n=r.retryQueue,n!==null&&(r.retryQueue=null,ml(e,n))));break;case 19:hl(t,e),vl(e),r&4&&(r=e.updateQueue,r!==null&&(e.updateQueue=null,ml(e,r)));break;case 30:break;case 21:break;default:hl(t,e),vl(e)}}function vl(e){var t=e.flags;if(t&2){try{for(var n,r=e.return;r!==null;){if(Jc(r)){n=r;break}r=r.return}if(n==null)throw Error(i(160));switch(n.tag){case 27:var a=n.stateNode;Zc(e,Yc(e),a);break;case 5:var o=n.stateNode;n.flags&32&&(Gt(o,``),n.flags&=-33),Zc(e,Yc(e),o);break;case 3:case 4:var s=n.stateNode.containerInfo;Xc(e,Yc(e),s);break;default:throw Error(i(161))}}catch(t){Z(e,e.return,t)}e.flags&=-3}t&4096&&(e.flags&=-4097)}function yl(e){if(e.subtreeFlags&1024)for(e=e.child;e!==null;){var t=e;yl(t),t.tag===5&&t.flags&1024&&t.stateNode.reset(),e=e.sibling}}function bl(e,t){if(t.subtreeFlags&8772)for(t=t.child;t!==null;)al(e,t.alternate,t),t=t.sibling}function xl(e){for(e=e.child;e!==null;){var t=e;switch(t.tag){case 0:case 11:case 14:case 15:Vc(4,t,t.return),xl(t);break;case 1:Gc(t,t.return);var n=t.stateNode;typeof n.componentWillUnmount==`function`&&Uc(t,t.return,n),xl(t);break;case 27:pf(t.stateNode);case 26:case 5:Gc(t,t.return),xl(t);break;case 22:t.memoizedState===null&&xl(t);break;case 30:xl(t);break;default:xl(t)}e=e.sibling}}function Sl(e,t,n){for(n&&=(t.subtreeFlags&8772)!=0,t=t.child;t!==null;){var r=t.alternate,i=e,a=t,o=a.flags;switch(a.tag){case 0:case 11:case 15:Sl(i,a,n),Bc(4,a);break;case 1:if(Sl(i,a,n),r=a,i=r.stateNode,typeof i.componentDidMount==`function`)try{i.componentDidMount()}catch(e){Z(r,r.return,e)}if(r=a,i=r.updateQueue,i!==null){var s=r.stateNode;try{var c=i.shared.hiddenCallbacks;if(c!==null)for(i.shared.hiddenCallbacks=null,i=0;i<c.length;i++)Ka(c[i],s)}catch(e){Z(r,r.return,e)}}n&&o&64&&Hc(a),Wc(a,a.return);break;case 27:Qc(a);case 26:case 5:Sl(i,a,n),n&&r===null&&o&4&&Kc(a),Wc(a,a.return);break;case 12:Sl(i,a,n);break;case 31:Sl(i,a,n),n&&o&4&&dl(i,a);break;case 13:Sl(i,a,n),n&&o&4&&fl(i,a);break;case 22:a.memoizedState===null&&Sl(i,a,n),Wc(a,a.return);break;case 30:break;default:Sl(i,a,n)}t=t.sibling}}function Cl(e,t){var n=null;e!==null&&e.memoizedState!==null&&e.memoizedState.cachePool!==null&&(n=e.memoizedState.cachePool.pool),e=null,t.memoizedState!==null&&t.memoizedState.cachePool!==null&&(e=t.memoizedState.cachePool.pool),e!==n&&(e!=null&&e.refCount++,n!=null&&aa(n))}function wl(e,t){e=null,t.alternate!==null&&(e=t.alternate.memoizedState.cache),t=t.memoizedState.cache,t!==e&&(t.refCount++,e!=null&&aa(e))}function Tl(e,t,n,r){if(t.subtreeFlags&10256)for(t=t.child;t!==null;)El(e,t,n,r),t=t.sibling}function El(e,t,n,r){var i=t.flags;switch(t.tag){case 0:case 11:case 15:Tl(e,t,n,r),i&2048&&Bc(9,t);break;case 1:Tl(e,t,n,r);break;case 3:Tl(e,t,n,r),i&2048&&(e=null,t.alternate!==null&&(e=t.alternate.memoizedState.cache),t=t.memoizedState.cache,t!==e&&(t.refCount++,e!=null&&aa(e)));break;case 12:if(i&2048){Tl(e,t,n,r),e=t.stateNode;try{var a=t.memoizedProps,o=a.id,s=a.onPostCommit;typeof s==`function`&&s(o,t.alternate===null?`mount`:`update`,e.passiveEffectDuration,-0)}catch(e){Z(t,t.return,e)}}else Tl(e,t,n,r);break;case 31:Tl(e,t,n,r);break;case 13:Tl(e,t,n,r);break;case 23:break;case 22:a=t.stateNode,o=t.alternate,t.memoizedState===null?a._visibility&2?Tl(e,t,n,r):(a._visibility|=2,Dl(e,t,n,r,(t.subtreeFlags&10256)!=0||!1)):a._visibility&2?Tl(e,t,n,r):Ol(e,t),i&2048&&Cl(o,t);break;case 24:Tl(e,t,n,r),i&2048&&wl(t.alternate,t);break;default:Tl(e,t,n,r)}}function Dl(e,t,n,r,i){for(i&&=(t.subtreeFlags&10256)!=0||!1,t=t.child;t!==null;){var a=e,o=t,s=n,c=r,l=o.flags;switch(o.tag){case 0:case 11:case 15:Dl(a,o,s,c,i),Bc(8,o);break;case 23:break;case 22:var u=o.stateNode;o.memoizedState===null?(u._visibility|=2,Dl(a,o,s,c,i)):u._visibility&2?Dl(a,o,s,c,i):Ol(a,o),i&&l&2048&&Cl(o.alternate,o);break;case 24:Dl(a,o,s,c,i),i&&l&2048&&wl(o.alternate,o);break;default:Dl(a,o,s,c,i)}t=t.sibling}}function Ol(e,t){if(t.subtreeFlags&10256)for(t=t.child;t!==null;){var n=e,r=t,i=r.flags;switch(r.tag){case 22:Ol(n,r),i&2048&&Cl(r.alternate,r);break;case 24:Ol(n,r),i&2048&&wl(r.alternate,r);break;default:Ol(n,r)}t=t.sibling}}var kl=8192;function Al(e,t,n){if(e.subtreeFlags&kl)for(e=e.child;e!==null;)jl(e,t,n),e=e.sibling}function jl(e,t,n){switch(e.tag){case 26:Al(e,t,n),e.flags&kl&&e.memoizedState!==null&&Gf(n,gl,e.memoizedState,e.memoizedProps);break;case 5:Al(e,t,n);break;case 3:case 4:var r=gl;gl=gf(e.stateNode.containerInfo),Al(e,t,n),gl=r;break;case 22:e.memoizedState===null&&(r=e.alternate,r!==null&&r.memoizedState!==null?(r=kl,kl=16777216,Al(e,t,n),kl=r):Al(e,t,n));break;default:Al(e,t,n)}}function Ml(e){var t=e.alternate;if(t!==null&&(e=t.child,e!==null)){t.child=null;do t=e.sibling,e.sibling=null,e=t;while(e!==null)}}function Nl(e){var t=e.deletions;if(e.flags&16){if(t!==null)for(var n=0;n<t.length;n++){var r=t[n];rl=r,Il(r,e)}Ml(e)}if(e.subtreeFlags&10256)for(e=e.child;e!==null;)Pl(e),e=e.sibling}function Pl(e){switch(e.tag){case 0:case 11:case 15:Nl(e),e.flags&2048&&Vc(9,e,e.return);break;case 3:Nl(e);break;case 12:Nl(e);break;case 22:var t=e.stateNode;e.memoizedState!==null&&t._visibility&2&&(e.return===null||e.return.tag!==13)?(t._visibility&=-3,Fl(e)):Nl(e);break;default:Nl(e)}}function Fl(e){var t=e.deletions;if(e.flags&16){if(t!==null)for(var n=0;n<t.length;n++){var r=t[n];rl=r,Il(r,e)}Ml(e)}for(e=e.child;e!==null;){switch(t=e,t.tag){case 0:case 11:case 15:Vc(8,t,t.return),Fl(t);break;case 22:n=t.stateNode,n._visibility&2&&(n._visibility&=-3,Fl(t));break;default:Fl(t)}e=e.sibling}}function Il(e,t){for(;rl!==null;){var n=rl;switch(n.tag){case 0:case 11:case 15:Vc(8,n,t);break;case 23:case 22:if(n.memoizedState!==null&&n.memoizedState.cachePool!==null){var r=n.memoizedState.cachePool.pool;r!=null&&r.refCount++}break;case 24:aa(n.memoizedState.cache)}if(r=n.child,r!==null)r.return=n,rl=r;else a:for(n=e;rl!==null;){r=rl;var i=r.sibling,a=r.return;if(ol(r),r===n){rl=null;break a}if(i!==null){i.return=a,rl=i;break a}rl=a}}}var Ll={getCacheForType:function(e){var t=Zi(ra),n=t.data.get(e);return n===void 0&&(n=e(),t.data.set(e,n)),n},cacheSignal:function(){return Zi(ra).controller.signal}},Rl=typeof WeakMap==`function`?WeakMap:Map,K=0,q=null,J=null,Y=0,X=0,zl=null,Bl=!1,Vl=!1,Hl=!1,Ul=0,Wl=0,Gl=0,Kl=0,ql=0,Jl=0,Yl=0,Xl=null,Zl=null,Ql=!1,$l=0,eu=0,tu=1/0,nu=null,ru=null,iu=0,au=null,ou=null,su=0,cu=0,lu=null,uu=null,du=0,fu=null;function pu(){return K&2&&Y!==0?Y&-Y:k.T===null?it():dd()}function mu(){if(Jl===0)if(!(Y&536870912)||U){var e=I;I<<=1,!(I&3932160)&&(I=262144),Jl=e}else Jl=536870912;return e=$a.current,e!==null&&(e.flags|=32),Jl}function hu(e,t,n){(e===q&&(X===2||X===9)||e.cancelPendingCommit!==null)&&(Su(e,0),yu(e,Y,Jl,!1)),Ze(e,n),(!(K&2)||e!==q)&&(e===q&&(!(K&2)&&(Kl|=n),Wl===4&&yu(e,Y,Jl,!1)),rd(e))}function gu(e,t,n){if(K&6)throw Error(i(327));var r=!n&&(t&127)==0&&(t&e.expiredLanes)===0||qe(e,t),a=r?Au(e,t):Ou(e,t,!0),o=r;do{if(a===0){Vl&&!r&&yu(e,t,0,!1);break}else{if(n=e.current.alternate,o&&!vu(n)){a=Ou(e,t,!1),o=!1;continue}if(a===2){if(o=t,e.errorRecoveryDisabledLanes&o)var s=0;else s=e.pendingLanes&-536870913,s=s===0?s&536870912?536870912:0:s;if(s!==0){t=s;a:{var c=e;a=Xl;var l=c.current.memoizedState.isDehydrated;if(l&&(Su(c,s).flags|=256),s=Ou(c,s,!1),s!==2){if(Hl&&!l){c.errorRecoveryDisabledLanes|=o,Kl|=o,a=4;break a}o=Zl,Zl=a,o!==null&&(Zl===null?Zl=o:Zl.push.apply(Zl,o))}a=s}if(o=!1,a!==2)continue}}if(a===1){Su(e,0),yu(e,t,0,!0);break}a:{switch(r=e,o=a,o){case 0:case 1:throw Error(i(345));case 4:if((t&4194048)!==t)break;case 6:yu(r,t,Jl,!Bl);break a;case 2:Zl=null;break;case 3:case 5:break;default:throw Error(i(329))}if((t&62914560)===t&&(a=$l+300-Oe(),10<a)){if(yu(r,t,Jl,!Bl),Ke(r,0,!0)!==0)break a;su=t,r.timeoutHandle=Kd(_u.bind(null,r,n,Zl,nu,Ql,t,Jl,Kl,Yl,Bl,o,`Throttled`,-0,0),a);break a}_u(r,n,Zl,nu,Ql,t,Jl,Kl,Yl,Bl,o,null,-0,0)}}break}while(1);rd(e)}function _u(e,t,n,r,i,a,o,s,c,l,u,d,f,p){if(e.timeoutHandle=-1,d=t.subtreeFlags,d&8192||(d&16785408)==16785408){d={stylesheets:null,count:0,imgCount:0,imgBytes:0,suspenseyImages:[],waitingForImages:!0,waitingForViewTransition:!1,unsuspend:$t},jl(t,a,d);var m=(a&62914560)===a?$l-Oe():(a&4194048)===a?eu-Oe():0;if(m=qf(d,m),m!==null){su=a,e.cancelPendingCommit=m(Lu.bind(null,e,t,a,n,r,i,o,s,c,u,d,null,f,p)),yu(e,a,o,!l);return}}Lu(e,t,a,n,r,i,o,s,c)}function vu(e){for(var t=e;;){var n=t.tag;if((n===0||n===11||n===15)&&t.flags&16384&&(n=t.updateQueue,n!==null&&(n=n.stores,n!==null)))for(var r=0;r<n.length;r++){var i=n[r],a=i.getSnapshot;i=i.value;try{if(!yr(a(),i))return!1}catch{return!1}}if(n=t.child,t.subtreeFlags&16384&&n!==null)n.return=t,t=n;else{if(t===e)break;for(;t.sibling===null;){if(t.return===null||t.return===e)return!0;t=t.return}t.sibling.return=t.return,t=t.sibling}}return!0}function yu(e,t,n,r){t&=~ql,t&=~Kl,e.suspendedLanes|=t,e.pingedLanes&=~t,r&&(e.warmLanes|=t),r=e.expirationTimes;for(var i=t;0<i;){var a=31-Be(i),o=1<<a;r[a]=-1,i&=~o}n!==0&&$e(e,n,t)}function bu(){return K&6?!0:(id(0,!1),!1)}function xu(){if(J!==null){if(X===0)var e=J.return;else e=J,Ui=Hi=null,Eo(e),Oa=null,ka=0,e=J;for(;e!==null;)zc(e.alternate,e),e=e.return;J=null}}function Su(e,t){var n=e.timeoutHandle;n!==-1&&(e.timeoutHandle=-1,qd(n)),n=e.cancelPendingCommit,n!==null&&(e.cancelPendingCommit=null,n()),su=0,xu(),q=e,J=n=si(e.current,null),Y=t,X=0,zl=null,Bl=!1,Vl=qe(e,t),Hl=!1,Yl=Jl=ql=Kl=Gl=Wl=0,Zl=Xl=null,Ql=!1,t&8&&(t|=t&32);var r=e.entangledLanes;if(r!==0)for(e=e.entanglements,r&=t;0<r;){var i=31-Be(r),a=1<<i;t|=e[i],r&=~a}return Ul=t,Zr(),n}function Cu(e,t){W=null,k.H=Is,t===va||t===ba?(t=Ea(),X=3):t===ya?(t=Ea(),X=4):X=t===ec?8:typeof t==`object`&&t&&typeof t.then==`function`?6:1,zl=t,J===null&&(Wl=1,Js(e,hi(t,e.current)))}function wu(){var e=$a.current;return e===null?!0:(Y&4194048)===Y?eo===null:(Y&62914560)===Y||Y&536870912?e===eo:!1}function Tu(){var e=k.H;return k.H=Is,e===null?Is:e}function Eu(){var e=k.A;return k.A=Ll,e}function Du(){Wl=4,Bl||(Y&4194048)!==Y&&$a.current!==null||(Vl=!0),!(Gl&134217727)&&!(Kl&134217727)||q===null||yu(q,Y,Jl,!1)}function Ou(e,t,n){var r=K;K|=2;var i=Tu(),a=Eu();(q!==e||Y!==t)&&(nu=null,Su(e,t)),t=!1;var o=Wl;a:do try{if(X!==0&&J!==null){var s=J,c=zl;switch(X){case 8:xu(),o=6;break a;case 3:case 2:case 9:case 6:$a.current===null&&(t=!0);var l=X;if(X=0,zl=null,Pu(e,s,c,l),n&&Vl){o=0;break a}break;default:l=X,X=0,zl=null,Pu(e,s,c,l)}}ku(),o=Wl;break}catch(t){Cu(e,t)}while(1);return t&&e.shellSuspendCounter++,Ui=Hi=null,K=r,k.H=i,k.A=a,J===null&&(q=null,Y=0,Zr()),o}function ku(){for(;J!==null;)Mu(J)}function Au(e,t){var n=K;K|=2;var r=Tu(),a=Eu();q!==e||Y!==t?(nu=null,tu=Oe()+500,Su(e,t)):Vl=qe(e,t);a:do try{if(X!==0&&J!==null){t=J;var o=zl;b:switch(X){case 1:X=0,zl=null,Pu(e,t,o,1);break;case 2:case 9:if(Sa(o)){X=0,zl=null,Nu(t);break}t=function(){X!==2&&X!==9||q!==e||(X=7),rd(e)},o.then(t,t);break a;case 3:X=7;break a;case 4:X=5;break a;case 7:Sa(o)?(X=0,zl=null,Nu(t)):(X=0,zl=null,Pu(e,t,o,7));break;case 5:var s=null;switch(J.tag){case 26:s=J.memoizedState;case 5:case 27:var c=J;if(s?Wf(s):c.stateNode.complete){X=0,zl=null;var l=c.sibling;if(l!==null)J=l;else{var u=c.return;u===null?J=null:(J=u,Fu(u))}break b}}X=0,zl=null,Pu(e,t,o,5);break;case 6:X=0,zl=null,Pu(e,t,o,6);break;case 8:xu(),Wl=6;break a;default:throw Error(i(462))}}ju();break}catch(t){Cu(e,t)}while(1);return Ui=Hi=null,k.H=r,k.A=a,K=n,J===null?(q=null,Y=0,Zr(),Wl):0}function ju(){for(;J!==null&&!Ee();)Mu(J)}function Mu(e){var t=Ac(e.alternate,e,Ul);e.memoizedProps=e.pendingProps,t===null?Fu(e):J=t}function Nu(e){var t=e,n=t.alternate;switch(t.tag){case 15:case 0:t=mc(n,t,t.pendingProps,t.type,void 0,Y);break;case 11:t=mc(n,t,t.pendingProps,t.type.render,t.ref,Y);break;case 5:Eo(t);default:zc(n,t),t=J=ci(t,Ul),t=Ac(n,t,Ul)}e.memoizedProps=e.pendingProps,t===null?Fu(e):J=t}function Pu(e,t,n,r){Ui=Hi=null,Eo(t),Oa=null,ka=0;var i=t.return;try{if($s(e,i,t,n,Y)){Wl=1,Js(e,hi(n,e.current)),J=null;return}}catch(t){if(i!==null)throw J=i,t;Wl=1,Js(e,hi(n,e.current)),J=null;return}t.flags&32768?(U||r===1?e=!0:Vl||Y&536870912?e=!1:(Bl=e=!0,(r===2||r===9||r===3||r===6)&&(r=$a.current,r!==null&&r.tag===13&&(r.flags|=16384))),Iu(t,e)):Fu(t)}function Fu(e){var t=e;do{if(t.flags&32768){Iu(t,Bl);return}e=t.return;var n=Lc(t.alternate,t,Ul);if(n!==null){J=n;return}if(t=t.sibling,t!==null){J=t;return}J=t=e}while(t!==null);Wl===0&&(Wl=5)}function Iu(e,t){do{var n=Rc(e.alternate,e);if(n!==null){n.flags&=32767,J=n;return}if(n=e.return,n!==null&&(n.flags|=32768,n.subtreeFlags=0,n.deletions=null),!t&&(e=e.sibling,e!==null)){J=e;return}J=e=n}while(e!==null);Wl=6,J=null}function Lu(e,t,n,r,a,o,s,c,l){e.cancelPendingCommit=null;do Hu();while(iu!==0);if(K&6)throw Error(i(327));if(t!==null){if(t===e.current)throw Error(i(177));if(o=t.lanes|t.childLanes,o|=Xr,Qe(e,n,o,s,c,l),e===q&&(J=q=null,Y=0),ou=t,au=e,su=n,cu=o,lu=a,uu=r,t.subtreeFlags&10256||t.flags&10256?(e.callbackNode=null,e.callbackPriority=0,Xu(Me,function(){return Uu(),null})):(e.callbackNode=null,e.callbackPriority=0),r=(t.flags&13878)!=0,t.subtreeFlags&13878||r){r=k.T,k.T=null,a=A.p,A.p=2,s=K,K|=4;try{il(e,t,n)}finally{K=s,A.p=a,k.T=r}}iu=1,Ru(),zu(),Bu()}}function Ru(){if(iu===1){iu=0;var e=au,t=ou,n=(t.flags&13878)!=0;if(t.subtreeFlags&13878||n){n=k.T,k.T=null;var r=A.p;A.p=2;var i=K;K|=4;try{_l(t,e);var a=zd,o=wr(e.containerInfo),s=a.focusedElem,c=a.selectionRange;if(o!==s&&s&&s.ownerDocument&&Cr(s.ownerDocument.documentElement,s)){if(c!==null&&Tr(s)){var l=c.start,u=c.end;if(u===void 0&&(u=l),`selectionStart`in s)s.selectionStart=l,s.selectionEnd=Math.min(u,s.value.length);else{var d=s.ownerDocument||document,f=d&&d.defaultView||window;if(f.getSelection){var p=f.getSelection(),m=s.textContent.length,h=Math.min(c.start,m),g=c.end===void 0?h:Math.min(c.end,m);!p.extend&&h>g&&(o=g,g=h,h=o);var _=Sr(s,h),v=Sr(s,g);if(_&&v&&(p.rangeCount!==1||p.anchorNode!==_.node||p.anchorOffset!==_.offset||p.focusNode!==v.node||p.focusOffset!==v.offset)){var y=d.createRange();y.setStart(_.node,_.offset),p.removeAllRanges(),h>g?(p.addRange(y),p.extend(v.node,v.offset)):(y.setEnd(v.node,v.offset),p.addRange(y))}}}}for(d=[],p=s;p=p.parentNode;)p.nodeType===1&&d.push({element:p,left:p.scrollLeft,top:p.scrollTop});for(typeof s.focus==`function`&&s.focus(),s=0;s<d.length;s++){var b=d[s];b.element.scrollLeft=b.left,b.element.scrollTop=b.top}}sp=!!Rd,zd=Rd=null}finally{K=i,A.p=r,k.T=n}}e.current=t,iu=2}}function zu(){if(iu===2){iu=0;var e=au,t=ou,n=(t.flags&8772)!=0;if(t.subtreeFlags&8772||n){n=k.T,k.T=null;var r=A.p;A.p=2;var i=K;K|=4;try{al(e,t.alternate,t)}finally{K=i,A.p=r,k.T=n}}iu=3}}function Bu(){if(iu===4||iu===3){iu=0,De();var e=au,t=ou,n=su,r=uu;t.subtreeFlags&10256||t.flags&10256?iu=5:(iu=0,ou=au=null,Vu(e,e.pendingLanes));var i=e.pendingLanes;if(i===0&&(ru=null),rt(n),t=t.stateNode,Re&&typeof Re.onCommitFiberRoot==`function`)try{Re.onCommitFiberRoot(Le,t,void 0,(t.current.flags&128)==128)}catch{}if(r!==null){t=k.T,i=A.p,A.p=2,k.T=null;try{for(var a=e.onRecoverableError,o=0;o<r.length;o++){var s=r[o];a(s.value,{componentStack:s.stack})}}finally{k.T=t,A.p=i}}su&3&&Hu(),rd(e),i=e.pendingLanes,n&261930&&i&42?e===fu?du++:(du=0,fu=e):du=0,id(0,!1)}}function Vu(e,t){(e.pooledCacheLanes&=t)===0&&(t=e.pooledCache,t!=null&&(e.pooledCache=null,aa(t)))}function Hu(){return Ru(),zu(),Bu(),Uu()}function Uu(){if(iu!==5)return!1;var e=au,t=cu;cu=0;var n=rt(su),r=k.T,a=A.p;try{A.p=32>n?32:n,k.T=null,n=lu,lu=null;var o=au,s=su;if(iu=0,ou=au=null,su=0,K&6)throw Error(i(331));var c=K;if(K|=4,Pl(o.current),El(o,o.current,s,n),K=c,id(0,!1),Re&&typeof Re.onPostCommitFiberRoot==`function`)try{Re.onPostCommitFiberRoot(Le,o)}catch{}return!0}finally{A.p=a,k.T=r,Vu(e,t)}}function Wu(e,t,n){t=hi(n,t),t=Xs(e.stateNode,t,2),e=Ba(e,t,2),e!==null&&(Ze(e,2),rd(e))}function Z(e,t,n){if(e.tag===3)Wu(e,e,n);else for(;t!==null;){if(t.tag===3){Wu(t,e,n);break}else if(t.tag===1){var r=t.stateNode;if(typeof t.type.getDerivedStateFromError==`function`||typeof r.componentDidCatch==`function`&&(ru===null||!ru.has(r))){e=hi(n,e),n=Zs(2),r=Ba(t,n,2),r!==null&&(Qs(n,r,t,e),Ze(r,2),rd(r));break}}t=t.return}}function Gu(e,t,n){var r=e.pingCache;if(r===null){r=e.pingCache=new Rl;var i=new Set;r.set(t,i)}else i=r.get(t),i===void 0&&(i=new Set,r.set(t,i));i.has(n)||(Hl=!0,i.add(n),e=Ku.bind(null,e,t,n),t.then(e,e))}function Ku(e,t,n){var r=e.pingCache;r!==null&&r.delete(t),e.pingedLanes|=e.suspendedLanes&n,e.warmLanes&=~n,q===e&&(Y&n)===n&&(Wl===4||Wl===3&&(Y&62914560)===Y&&300>Oe()-$l?!(K&2)&&Su(e,0):ql|=n,Yl===Y&&(Yl=0)),rd(e)}function qu(e,t){t===0&&(t=Ye()),e=ei(e,t),e!==null&&(Ze(e,t),rd(e))}function Ju(e){var t=e.memoizedState,n=0;t!==null&&(n=t.retryLane),qu(e,n)}function Yu(e,t){var n=0;switch(e.tag){case 31:case 13:var r=e.stateNode,a=e.memoizedState;a!==null&&(n=a.retryLane);break;case 19:r=e.stateNode;break;case 22:r=e.stateNode._retryCache;break;default:throw Error(i(314))}r!==null&&r.delete(t),qu(e,n)}function Xu(e,t){return we(e,t)}var Zu=null,Qu=null,$u=!1,ed=!1,td=!1,nd=0;function rd(e){e!==Qu&&e.next===null&&(Qu===null?Zu=Qu=e:Qu=Qu.next=e),ed=!0,$u||($u=!0,ud())}function id(e,t){if(!td&&ed){td=!0;do for(var n=!1,r=Zu;r!==null;){if(!t)if(e!==0){var i=r.pendingLanes;if(i===0)var a=0;else{var o=r.suspendedLanes,s=r.pingedLanes;a=(1<<31-Be(42|e)+1)-1,a&=i&~(o&~s),a=a&201326741?a&201326741|1:a?a|2:0}a!==0&&(n=!0,ld(r,a))}else a=Y,a=Ke(r,r===q?a:0,r.cancelPendingCommit!==null||r.timeoutHandle!==-1),!(a&3)||qe(r,a)||(n=!0,ld(r,a));r=r.next}while(n);td=!1}}function ad(){od()}function od(){ed=$u=!1;var e=0;nd!==0&&Gd()&&(e=nd);for(var t=Oe(),n=null,r=Zu;r!==null;){var i=r.next,a=sd(r,t);a===0?(r.next=null,n===null?Zu=i:n.next=i,i===null&&(Qu=n)):(n=r,(e!==0||a&3)&&(ed=!0)),r=i}iu!==0&&iu!==5||id(e,!1),nd!==0&&(nd=0)}function sd(e,t){for(var n=e.suspendedLanes,r=e.pingedLanes,i=e.expirationTimes,a=e.pendingLanes&-62914561;0<a;){var o=31-Be(a),s=1<<o,c=i[o];c===-1?((s&n)===0||(s&r)!==0)&&(i[o]=Je(s,t)):c<=t&&(e.expiredLanes|=s),a&=~s}if(t=q,n=Y,n=Ke(e,e===t?n:0,e.cancelPendingCommit!==null||e.timeoutHandle!==-1),r=e.callbackNode,n===0||e===t&&(X===2||X===9)||e.cancelPendingCommit!==null)return r!==null&&r!==null&&Te(r),e.callbackNode=null,e.callbackPriority=0;if(!(n&3)||qe(e,n)){if(t=n&-n,t===e.callbackPriority)return t;switch(r!==null&&Te(r),rt(n)){case 2:case 8:n=je;break;case 32:n=Me;break;case 268435456:n=Pe;break;default:n=Me}return r=cd.bind(null,e),n=we(n,r),e.callbackPriority=t,e.callbackNode=n,t}return r!==null&&r!==null&&Te(r),e.callbackPriority=2,e.callbackNode=null,2}function cd(e,t){if(iu!==0&&iu!==5)return e.callbackNode=null,e.callbackPriority=0,null;var n=e.callbackNode;if(Hu()&&e.callbackNode!==n)return null;var r=Y;return r=Ke(e,e===q?r:0,e.cancelPendingCommit!==null||e.timeoutHandle!==-1),r===0?null:(gu(e,r,t),sd(e,Oe()),e.callbackNode!=null&&e.callbackNode===n?cd.bind(null,e):null)}function ld(e,t){if(Hu())return null;gu(e,t,!0)}function ud(){Yd(function(){K&6?we(Ae,ad):od()})}function dd(){if(nd===0){var e=ca;e===0&&(e=We,We<<=1,!(We&261888)&&(We=256)),nd=e}return nd}function fd(e){return e==null||typeof e==`symbol`||typeof e==`boolean`?null:typeof e==`function`?e:Qt(``+e)}function pd(e,t){var n=t.ownerDocument.createElement(`input`);return n.name=t.name,n.value=t.value,e.id&&n.setAttribute(`form`,e.id),t.parentNode.insertBefore(n,t),e=new FormData(e),n.parentNode.removeChild(n),e}function md(e,t,n,r,i){if(t===`submit`&&n&&n.stateNode===i){var a=fd((i[ct]||null).action),o=r.submitter;o&&(t=(t=o[ct]||null)?fd(t.formAction):o.getAttribute(`formAction`),t!==null&&(a=t,o=null));var s=new vn(`action`,`action`,null,r,i);e.push({event:s,listeners:[{instance:null,listener:function(){if(r.defaultPrevented){if(nd!==0){var e=o?pd(i,o):new FormData(i);Ss(n,{pending:!0,data:e,method:i.method,action:a},null,e)}}else typeof a==`function`&&(s.preventDefault(),e=o?pd(i,o):new FormData(i),Ss(n,{pending:!0,data:e,method:i.method,action:a},a,e))},currentTarget:i}]})}}for(var hd=0;hd<Gr.length;hd++){var gd=Gr[hd];Kr(gd.toLowerCase(),`on`+(gd[0].toUpperCase()+gd.slice(1)))}Kr(Lr,`onAnimationEnd`),Kr(Rr,`onAnimationIteration`),Kr(zr,`onAnimationStart`),Kr(`dblclick`,`onDoubleClick`),Kr(`focusin`,`onFocus`),Kr(`focusout`,`onBlur`),Kr(Br,`onTransitionRun`),Kr(Vr,`onTransitionStart`),Kr(Hr,`onTransitionCancel`),Kr(Ur,`onTransitionEnd`),Ct(`onMouseEnter`,[`mouseout`,`mouseover`]),Ct(`onMouseLeave`,[`mouseout`,`mouseover`]),Ct(`onPointerEnter`,[`pointerout`,`pointerover`]),Ct(`onPointerLeave`,[`pointerout`,`pointerover`]),St(`onChange`,`change click focusin focusout input keydown keyup selectionchange`.split(` `)),St(`onSelect`,`focusout contextmenu dragend focusin keydown keyup mousedown mouseup selectionchange`.split(` `)),St(`onBeforeInput`,[`compositionend`,`keypress`,`textInput`,`paste`]),St(`onCompositionEnd`,`compositionend focusout keydown keypress keyup mousedown`.split(` `)),St(`onCompositionStart`,`compositionstart focusout keydown keypress keyup mousedown`.split(` `)),St(`onCompositionUpdate`,`compositionupdate focusout keydown keypress keyup mousedown`.split(` `));var _d=`abort canplay canplaythrough durationchange emptied encrypted ended error loadeddata loadedmetadata loadstart pause play playing progress ratechange resize seeked seeking stalled suspend timeupdate volumechange waiting`.split(` `),vd=new Set(`beforetoggle cancel close invalid load scroll scrollend toggle`.split(` `).concat(_d));function yd(e,t){t=(t&4)!=0;for(var n=0;n<e.length;n++){var r=e[n],i=r.event;r=r.listeners;a:{var a=void 0;if(t)for(var o=r.length-1;0<=o;o--){var s=r[o],c=s.instance,l=s.currentTarget;if(s=s.listener,c!==a&&i.isPropagationStopped())break a;a=s,i.currentTarget=l;try{a(i)}catch(e){qr(e)}i.currentTarget=null,a=c}else for(o=0;o<r.length;o++){if(s=r[o],c=s.instance,l=s.currentTarget,s=s.listener,c!==a&&i.isPropagationStopped())break a;a=s,i.currentTarget=l;try{a(i)}catch(e){qr(e)}i.currentTarget=null,a=c}}}}function Q(e,t){var n=t[ut];n===void 0&&(n=t[ut]=new Set);var r=e+`__bubble`;n.has(r)||(Cd(t,e,2,!1),n.add(r))}function bd(e,t,n){var r=0;t&&(r|=4),Cd(n,e,r,t)}var xd=`_reactListening`+Math.random().toString(36).slice(2);function Sd(e){if(!e[xd]){e[xd]=!0,bt.forEach(function(t){t!==`selectionchange`&&(vd.has(t)||bd(t,!1,e),bd(t,!0,e))});var t=e.nodeType===9?e:e.ownerDocument;t===null||t[xd]||(t[xd]=!0,bd(`selectionchange`,!1,t))}}function Cd(e,t,n,r){switch(mp(t)){case 2:var i=cp;break;case 8:i=lp;break;default:i=up}n=i.bind(null,t,n,e),i=void 0,!cn||t!==`touchstart`&&t!==`touchmove`&&t!==`wheel`||(i=!0),r?i===void 0?e.addEventListener(t,n,!0):e.addEventListener(t,n,{capture:!0,passive:i}):i===void 0?e.addEventListener(t,n,!1):e.addEventListener(t,n,{passive:i})}function wd(e,t,n,r,i){var a=r;if(!(t&1)&&!(t&2)&&r!==null)a:for(;;){if(r===null)return;var s=r.tag;if(s===3||s===4){var c=r.stateNode.containerInfo;if(c===i)break;if(s===4)for(s=r.return;s!==null;){var l=s.tag;if((l===3||l===4)&&s.stateNode.containerInfo===i)return;s=s.return}for(;c!==null;){if(s=R(c),s===null)return;if(l=s.tag,l===5||l===6||l===26||l===27){r=a=s;continue a}c=c.parentNode}}r=r.return}on(function(){var r=a,i=tn(n),s=[];a:{var c=Wr.get(e);if(c!==void 0){var l=vn,u=e;switch(e){case`keypress`:if(pn(n)===0)break a;case`keydown`:case`keyup`:l=In;break;case`focusin`:u=`focus`,l=Dn;break;case`focusout`:u=`blur`,l=Dn;break;case`beforeblur`:case`afterblur`:l=Dn;break;case`click`:if(n.button===2)break a;case`auxclick`:case`dblclick`:case`mousedown`:case`mousemove`:case`mouseup`:case`mouseout`:case`mouseover`:case`contextmenu`:l=Tn;break;case`drag`:case`dragend`:case`dragenter`:case`dragexit`:case`dragleave`:case`dragover`:case`dragstart`:case`drop`:l=En;break;case`touchcancel`:case`touchend`:case`touchmove`:case`touchstart`:l=Rn;break;case Lr:case Rr:case zr:l=On;break;case Ur:l=zn;break;case`scroll`:case`scrollend`:l=bn;break;case`wheel`:l=Bn;break;case`copy`:case`cut`:case`paste`:l=kn;break;case`gotpointercapture`:case`lostpointercapture`:case`pointercancel`:case`pointerdown`:case`pointermove`:case`pointerout`:case`pointerover`:case`pointerup`:l=Ln;break;case`toggle`:case`beforetoggle`:l=Vn}var d=(t&4)!=0,f=!d&&(e===`scroll`||e===`scrollend`),p=d?c===null?null:c+`Capture`:c;d=[];for(var m=r,h;m!==null;){var g=m;if(h=g.stateNode,g=g.tag,g!==5&&g!==26&&g!==27||h===null||p===null||(g=sn(m,p),g!=null&&d.push(Td(m,g,h))),f)break;m=m.return}0<d.length&&(c=new l(c,u,null,n,i),s.push({event:c,listeners:d}))}}if(!(t&7)){a:{if(c=e===`mouseover`||e===`pointerover`,l=e===`mouseout`||e===`pointerout`,c&&n!==en&&(u=n.relatedTarget||n.fromElement)&&(R(u)||u[lt]))break a;if((l||c)&&(c=i.window===i?i:(c=i.ownerDocument)?c.defaultView||c.parentWindow:window,l?(u=n.relatedTarget||n.toElement,l=r,u=u?R(u):null,u!==null&&(f=o(u),d=u.tag,u!==f||d!==5&&d!==27&&d!==6)&&(u=null)):(l=null,u=r),l!==u)){if(d=Tn,g=`onMouseLeave`,p=`onMouseEnter`,m=`mouse`,(e===`pointerout`||e===`pointerover`)&&(d=Ln,g=`onPointerLeave`,p=`onPointerEnter`,m=`pointer`),f=l==null?c:_t(l),h=u==null?c:_t(u),c=new d(g,m+`leave`,l,n,i),c.target=f,c.relatedTarget=h,g=null,R(i)===r&&(d=new d(p,m+`enter`,u,n,i),d.target=h,d.relatedTarget=f,g=d),f=g,l&&u)b:{for(d=Dd,p=l,m=u,h=0,g=p;g;g=d(g))h++;g=0;for(var _=m;_;_=d(_))g++;for(;0<h-g;)p=d(p),h--;for(;0<g-h;)m=d(m),g--;for(;h--;){if(p===m||m!==null&&p===m.alternate){d=p;break b}p=d(p),m=d(m)}d=null}else d=null;l!==null&&Od(s,c,l,d,!1),u!==null&&f!==null&&Od(s,f,u,d,!0)}}a:{if(c=r?_t(r):window,l=c.nodeName&&c.nodeName.toLowerCase(),l===`select`||l===`input`&&c.type===`file`)var v=sr;else if(tr(c))if(cr)v=_r;else{v=hr;var y=mr}else l=c.nodeName,!l||l.toLowerCase()!==`input`||c.type!==`checkbox`&&c.type!==`radio`?r&&Yt(r.elementType)&&(v=sr):v=gr;if(v&&=v(e,r)){nr(s,v,n,i);break a}y&&y(e,c,r),e===`focusout`&&r&&c.type===`number`&&r.memoizedProps.value!=null&&Vt(c,`number`,c.value)}switch(y=r?_t(r):window,e){case`focusin`:(tr(y)||y.contentEditable===`true`)&&(Dr=y,Or=r,kr=null);break;case`focusout`:kr=Or=Dr=null;break;case`mousedown`:Ar=!0;break;case`contextmenu`:case`mouseup`:case`dragend`:Ar=!1,jr(s,n,i);break;case`selectionchange`:if(Er)break;case`keydown`:case`keyup`:jr(s,n,i)}var b;if(Un)b:{switch(e){case`compositionstart`:var x=`onCompositionStart`;break b;case`compositionend`:x=`onCompositionEnd`;break b;case`compositionupdate`:x=`onCompositionUpdate`;break b}x=void 0}else Zn?Yn(e,n)&&(x=`onCompositionEnd`):e===`keydown`&&n.keyCode===229&&(x=`onCompositionStart`);x&&(Kn&&n.locale!==`ko`&&(Zn||x!==`onCompositionStart`?x===`onCompositionEnd`&&Zn&&(b=fn()):(un=i,V=`value`in un?un.value:un.textContent,Zn=!0)),y=Ed(r,x),0<y.length&&(x=new An(x,e,null,n,i),s.push({event:x,listeners:y}),b?x.data=b:(b=Xn(n),b!==null&&(x.data=b)))),(b=Gn?Qn(e,n):$n(e,n))&&(x=Ed(r,`onBeforeInput`),0<x.length&&(y=new An(`onBeforeInput`,`beforeinput`,null,n,i),s.push({event:y,listeners:x}),y.data=b)),md(s,e,r,n,i)}yd(s,t)})}function Td(e,t,n){return{instance:e,listener:t,currentTarget:n}}function Ed(e,t){for(var n=t+`Capture`,r=[];e!==null;){var i=e,a=i.stateNode;if(i=i.tag,i!==5&&i!==26&&i!==27||a===null||(i=sn(e,n),i!=null&&r.unshift(Td(e,i,a)),i=sn(e,t),i!=null&&r.push(Td(e,i,a))),e.tag===3)return r;e=e.return}return[]}function Dd(e){if(e===null)return null;do e=e.return;while(e&&e.tag!==5&&e.tag!==27);return e||null}function Od(e,t,n,r,i){for(var a=t._reactName,o=[];n!==null&&n!==r;){var s=n,c=s.alternate,l=s.stateNode;if(s=s.tag,c!==null&&c===r)break;s!==5&&s!==26&&s!==27||l===null||(c=l,i?(l=sn(n,a),l!=null&&o.unshift(Td(n,l,c))):i||(l=sn(n,a),l!=null&&o.push(Td(n,l,c)))),n=n.return}o.length!==0&&e.push({event:t,listeners:o})}var kd=/\r\n?/g,Ad=/\u0000|\uFFFD/g;function jd(e){return(typeof e==`string`?e:``+e).replace(kd,`
`).replace(Ad,``)}function Md(e,t){return t=jd(t),jd(e)===t}function $(e,t,n,r,a,o){switch(n){case`children`:typeof r==`string`?t===`body`||t===`textarea`&&r===``||Gt(e,r):(typeof r==`number`||typeof r==`bigint`)&&t!==`body`&&Gt(e,``+r);break;case`className`:kt(e,`class`,r);break;case`tabIndex`:kt(e,`tabindex`,r);break;case`dir`:case`role`:case`viewBox`:case`width`:case`height`:kt(e,n,r);break;case`style`:Jt(e,r,o);break;case`data`:if(t!==`object`){kt(e,`data`,r);break}case`src`:case`href`:if(r===``&&(t!==`a`||n!==`href`)){e.removeAttribute(n);break}if(r==null||typeof r==`function`||typeof r==`symbol`||typeof r==`boolean`){e.removeAttribute(n);break}r=Qt(``+r),e.setAttribute(n,r);break;case`action`:case`formAction`:if(typeof r==`function`){e.setAttribute(n,`javascript:throw new Error('A React form was unexpectedly submitted. If you called form.submit() manually, consider using form.requestSubmit() instead. If you\\'re trying to use event.stopPropagation() in a submit event handler, consider also calling event.preventDefault().')`);break}else typeof o==`function`&&(n===`formAction`?(t!==`input`&&$(e,t,`name`,a.name,a,null),$(e,t,`formEncType`,a.formEncType,a,null),$(e,t,`formMethod`,a.formMethod,a,null),$(e,t,`formTarget`,a.formTarget,a,null)):($(e,t,`encType`,a.encType,a,null),$(e,t,`method`,a.method,a,null),$(e,t,`target`,a.target,a,null)));if(r==null||typeof r==`symbol`||typeof r==`boolean`){e.removeAttribute(n);break}r=Qt(``+r),e.setAttribute(n,r);break;case`onClick`:r!=null&&(e.onclick=$t);break;case`onScroll`:r!=null&&Q(`scroll`,e);break;case`onScrollEnd`:r!=null&&Q(`scrollend`,e);break;case`dangerouslySetInnerHTML`:if(r!=null){if(typeof r!=`object`||!(`__html`in r))throw Error(i(61));if(n=r.__html,n!=null){if(a.children!=null)throw Error(i(60));e.innerHTML=n}}break;case`multiple`:e.multiple=r&&typeof r!=`function`&&typeof r!=`symbol`;break;case`muted`:e.muted=r&&typeof r!=`function`&&typeof r!=`symbol`;break;case`suppressContentEditableWarning`:case`suppressHydrationWarning`:case`defaultValue`:case`defaultChecked`:case`innerHTML`:case`ref`:break;case`autoFocus`:break;case`xlinkHref`:if(r==null||typeof r==`function`||typeof r==`boolean`||typeof r==`symbol`){e.removeAttribute(`xlink:href`);break}n=Qt(``+r),e.setAttributeNS(`http://www.w3.org/1999/xlink`,`xlink:href`,n);break;case`contentEditable`:case`spellCheck`:case`draggable`:case`value`:case`autoReverse`:case`externalResourcesRequired`:case`focusable`:case`preserveAlpha`:r!=null&&typeof r!=`function`&&typeof r!=`symbol`?e.setAttribute(n,``+r):e.removeAttribute(n);break;case`inert`:case`allowFullScreen`:case`async`:case`autoPlay`:case`controls`:case`default`:case`defer`:case`disabled`:case`disablePictureInPicture`:case`disableRemotePlayback`:case`formNoValidate`:case`hidden`:case`loop`:case`noModule`:case`noValidate`:case`open`:case`playsInline`:case`readOnly`:case`required`:case`reversed`:case`scoped`:case`seamless`:case`itemScope`:r&&typeof r!=`function`&&typeof r!=`symbol`?e.setAttribute(n,``):e.removeAttribute(n);break;case`capture`:case`download`:!0===r?e.setAttribute(n,``):!1!==r&&r!=null&&typeof r!=`function`&&typeof r!=`symbol`?e.setAttribute(n,r):e.removeAttribute(n);break;case`cols`:case`rows`:case`size`:case`span`:r!=null&&typeof r!=`function`&&typeof r!=`symbol`&&!isNaN(r)&&1<=r?e.setAttribute(n,r):e.removeAttribute(n);break;case`rowSpan`:case`start`:r==null||typeof r==`function`||typeof r==`symbol`||isNaN(r)?e.removeAttribute(n):e.setAttribute(n,r);break;case`popover`:Q(`beforetoggle`,e),Q(`toggle`,e),Ot(e,`popover`,r);break;case`xlinkActuate`:At(e,`http://www.w3.org/1999/xlink`,`xlink:actuate`,r);break;case`xlinkArcrole`:At(e,`http://www.w3.org/1999/xlink`,`xlink:arcrole`,r);break;case`xlinkRole`:At(e,`http://www.w3.org/1999/xlink`,`xlink:role`,r);break;case`xlinkShow`:At(e,`http://www.w3.org/1999/xlink`,`xlink:show`,r);break;case`xlinkTitle`:At(e,`http://www.w3.org/1999/xlink`,`xlink:title`,r);break;case`xlinkType`:At(e,`http://www.w3.org/1999/xlink`,`xlink:type`,r);break;case`xmlBase`:At(e,`http://www.w3.org/XML/1998/namespace`,`xml:base`,r);break;case`xmlLang`:At(e,`http://www.w3.org/XML/1998/namespace`,`xml:lang`,r);break;case`xmlSpace`:At(e,`http://www.w3.org/XML/1998/namespace`,`xml:space`,r);break;case`is`:Ot(e,`is`,r);break;case`innerText`:case`textContent`:break;default:(!(2<n.length)||n[0]!==`o`&&n[0]!==`O`||n[1]!==`n`&&n[1]!==`N`)&&(n=Xt.get(n)||n,Ot(e,n,r))}}function Nd(e,t,n,r,a,o){switch(n){case`style`:Jt(e,r,o);break;case`dangerouslySetInnerHTML`:if(r!=null){if(typeof r!=`object`||!(`__html`in r))throw Error(i(61));if(n=r.__html,n!=null){if(a.children!=null)throw Error(i(60));e.innerHTML=n}}break;case`children`:typeof r==`string`?Gt(e,r):(typeof r==`number`||typeof r==`bigint`)&&Gt(e,``+r);break;case`onScroll`:r!=null&&Q(`scroll`,e);break;case`onScrollEnd`:r!=null&&Q(`scrollend`,e);break;case`onClick`:r!=null&&(e.onclick=$t);break;case`suppressContentEditableWarning`:case`suppressHydrationWarning`:case`innerHTML`:case`ref`:break;case`innerText`:case`textContent`:break;default:if(!xt.hasOwnProperty(n))a:{if(n[0]===`o`&&n[1]===`n`&&(a=n.endsWith(`Capture`),t=n.slice(2,a?n.length-7:void 0),o=e[ct]||null,o=o==null?null:o[n],typeof o==`function`&&e.removeEventListener(t,o,a),typeof r==`function`)){typeof o!=`function`&&o!==null&&(n in e?e[n]=null:e.hasAttribute(n)&&e.removeAttribute(n)),e.addEventListener(t,r,a);break a}n in e?e[n]=r:!0===r?e.setAttribute(n,``):Ot(e,n,r)}}}function Pd(e,t,n){switch(t){case`div`:case`span`:case`svg`:case`path`:case`a`:case`g`:case`p`:case`li`:break;case`img`:Q(`error`,e),Q(`load`,e);var r=!1,a=!1,o;for(o in n)if(n.hasOwnProperty(o)){var s=n[o];if(s!=null)switch(o){case`src`:r=!0;break;case`srcSet`:a=!0;break;case`children`:case`dangerouslySetInnerHTML`:throw Error(i(137,t));default:$(e,t,o,s,n,null)}}a&&$(e,t,`srcSet`,n.srcSet,n,null),r&&$(e,t,`src`,n.src,n,null);return;case`input`:Q(`invalid`,e);var c=o=s=a=null,l=null,u=null;for(r in n)if(n.hasOwnProperty(r)){var d=n[r];if(d!=null)switch(r){case`name`:a=d;break;case`type`:s=d;break;case`checked`:l=d;break;case`defaultChecked`:u=d;break;case`value`:o=d;break;case`defaultValue`:c=d;break;case`children`:case`dangerouslySetInnerHTML`:if(d!=null)throw Error(i(137,t));break;default:$(e,t,r,d,n,null)}}Bt(e,o,c,l,u,s,a,!1);return;case`select`:for(a in Q(`invalid`,e),r=s=o=null,n)if(n.hasOwnProperty(a)&&(c=n[a],c!=null))switch(a){case`value`:o=c;break;case`defaultValue`:s=c;break;case`multiple`:r=c;default:$(e,t,a,c,n,null)}t=o,n=s,e.multiple=!!r,t==null?n!=null&&Ht(e,!!r,n,!0):Ht(e,!!r,t,!1);return;case`textarea`:for(s in Q(`invalid`,e),o=a=r=null,n)if(n.hasOwnProperty(s)&&(c=n[s],c!=null))switch(s){case`value`:r=c;break;case`defaultValue`:a=c;break;case`children`:o=c;break;case`dangerouslySetInnerHTML`:if(c!=null)throw Error(i(91));break;default:$(e,t,s,c,n,null)}Wt(e,r,a,o);return;case`option`:for(l in n)if(n.hasOwnProperty(l)&&(r=n[l],r!=null))switch(l){case`selected`:e.selected=r&&typeof r!=`function`&&typeof r!=`symbol`;break;default:$(e,t,l,r,n,null)}return;case`dialog`:Q(`beforetoggle`,e),Q(`toggle`,e),Q(`cancel`,e),Q(`close`,e);break;case`iframe`:case`object`:Q(`load`,e);break;case`video`:case`audio`:for(r=0;r<_d.length;r++)Q(_d[r],e);break;case`image`:Q(`error`,e),Q(`load`,e);break;case`details`:Q(`toggle`,e);break;case`embed`:case`source`:case`link`:Q(`error`,e),Q(`load`,e);case`area`:case`base`:case`br`:case`col`:case`hr`:case`keygen`:case`meta`:case`param`:case`track`:case`wbr`:case`menuitem`:for(u in n)if(n.hasOwnProperty(u)&&(r=n[u],r!=null))switch(u){case`children`:case`dangerouslySetInnerHTML`:throw Error(i(137,t));default:$(e,t,u,r,n,null)}return;default:if(Yt(t)){for(d in n)n.hasOwnProperty(d)&&(r=n[d],r!==void 0&&Nd(e,t,d,r,n,void 0));return}}for(c in n)n.hasOwnProperty(c)&&(r=n[c],r!=null&&$(e,t,c,r,n,null))}function Fd(e,t,n,r){switch(t){case`div`:case`span`:case`svg`:case`path`:case`a`:case`g`:case`p`:case`li`:break;case`input`:var a=null,o=null,s=null,c=null,l=null,u=null,d=null;for(m in n){var f=n[m];if(n.hasOwnProperty(m)&&f!=null)switch(m){case`checked`:break;case`value`:break;case`defaultValue`:l=f;default:r.hasOwnProperty(m)||$(e,t,m,null,r,f)}}for(var p in r){var m=r[p];if(f=n[p],r.hasOwnProperty(p)&&(m!=null||f!=null))switch(p){case`type`:o=m;break;case`name`:a=m;break;case`checked`:u=m;break;case`defaultChecked`:d=m;break;case`value`:s=m;break;case`defaultValue`:c=m;break;case`children`:case`dangerouslySetInnerHTML`:if(m!=null)throw Error(i(137,t));break;default:m!==f&&$(e,t,p,m,r,f)}}zt(e,s,c,l,u,d,o,a);return;case`select`:for(o in m=s=c=p=null,n)if(l=n[o],n.hasOwnProperty(o)&&l!=null)switch(o){case`value`:break;case`multiple`:m=l;default:r.hasOwnProperty(o)||$(e,t,o,null,r,l)}for(a in r)if(o=r[a],l=n[a],r.hasOwnProperty(a)&&(o!=null||l!=null))switch(a){case`value`:p=o;break;case`defaultValue`:c=o;break;case`multiple`:s=o;default:o!==l&&$(e,t,a,o,r,l)}t=c,n=s,r=m,p==null?!!r!=!!n&&(t==null?Ht(e,!!n,n?[]:``,!1):Ht(e,!!n,t,!0)):Ht(e,!!n,p,!1);return;case`textarea`:for(c in m=p=null,n)if(a=n[c],n.hasOwnProperty(c)&&a!=null&&!r.hasOwnProperty(c))switch(c){case`value`:break;case`children`:break;default:$(e,t,c,null,r,a)}for(s in r)if(a=r[s],o=n[s],r.hasOwnProperty(s)&&(a!=null||o!=null))switch(s){case`value`:p=a;break;case`defaultValue`:m=a;break;case`children`:break;case`dangerouslySetInnerHTML`:if(a!=null)throw Error(i(91));break;default:a!==o&&$(e,t,s,a,r,o)}Ut(e,p,m);return;case`option`:for(var h in n)if(p=n[h],n.hasOwnProperty(h)&&p!=null&&!r.hasOwnProperty(h))switch(h){case`selected`:e.selected=!1;break;default:$(e,t,h,null,r,p)}for(l in r)if(p=r[l],m=n[l],r.hasOwnProperty(l)&&p!==m&&(p!=null||m!=null))switch(l){case`selected`:e.selected=p&&typeof p!=`function`&&typeof p!=`symbol`;break;default:$(e,t,l,p,r,m)}return;case`img`:case`link`:case`area`:case`base`:case`br`:case`col`:case`embed`:case`hr`:case`keygen`:case`meta`:case`param`:case`source`:case`track`:case`wbr`:case`menuitem`:for(var g in n)p=n[g],n.hasOwnProperty(g)&&p!=null&&!r.hasOwnProperty(g)&&$(e,t,g,null,r,p);for(u in r)if(p=r[u],m=n[u],r.hasOwnProperty(u)&&p!==m&&(p!=null||m!=null))switch(u){case`children`:case`dangerouslySetInnerHTML`:if(p!=null)throw Error(i(137,t));break;default:$(e,t,u,p,r,m)}return;default:if(Yt(t)){for(var _ in n)p=n[_],n.hasOwnProperty(_)&&p!==void 0&&!r.hasOwnProperty(_)&&Nd(e,t,_,void 0,r,p);for(d in r)p=r[d],m=n[d],!r.hasOwnProperty(d)||p===m||p===void 0&&m===void 0||Nd(e,t,d,p,r,m);return}}for(var v in n)p=n[v],n.hasOwnProperty(v)&&p!=null&&!r.hasOwnProperty(v)&&$(e,t,v,null,r,p);for(f in r)p=r[f],m=n[f],!r.hasOwnProperty(f)||p===m||p==null&&m==null||$(e,t,f,p,r,m)}function Id(e){switch(e){case`css`:case`script`:case`font`:case`img`:case`image`:case`input`:case`link`:return!0;default:return!1}}function Ld(){if(typeof performance.getEntriesByType==`function`){for(var e=0,t=0,n=performance.getEntriesByType(`resource`),r=0;r<n.length;r++){var i=n[r],a=i.transferSize,o=i.initiatorType,s=i.duration;if(a&&s&&Id(o)){for(o=0,s=i.responseEnd,r+=1;r<n.length;r++){var c=n[r],l=c.startTime;if(l>s)break;var u=c.transferSize,d=c.initiatorType;u&&Id(d)&&(c=c.responseEnd,o+=u*(c<s?1:(s-l)/(c-l)))}if(--r,t+=8*(a+o)/(i.duration/1e3),e++,10<e)break}}if(0<e)return t/e/1e6}return navigator.connection&&(e=navigator.connection.downlink,typeof e==`number`)?e:5}var Rd=null,zd=null;function Bd(e){return e.nodeType===9?e:e.ownerDocument}function Vd(e){switch(e){case`http://www.w3.org/2000/svg`:return 1;case`http://www.w3.org/1998/Math/MathML`:return 2;default:return 0}}function Hd(e,t){if(e===0)switch(t){case`svg`:return 1;case`math`:return 2;default:return 0}return e===1&&t===`foreignObject`?0:e}function Ud(e,t){return e===`textarea`||e===`noscript`||typeof t.children==`string`||typeof t.children==`number`||typeof t.children==`bigint`||typeof t.dangerouslySetInnerHTML==`object`&&t.dangerouslySetInnerHTML!==null&&t.dangerouslySetInnerHTML.__html!=null}var Wd=null;function Gd(){var e=window.event;return e&&e.type===`popstate`?e===Wd?!1:(Wd=e,!0):(Wd=null,!1)}var Kd=typeof setTimeout==`function`?setTimeout:void 0,qd=typeof clearTimeout==`function`?clearTimeout:void 0,Jd=typeof Promise==`function`?Promise:void 0,Yd=typeof queueMicrotask==`function`?queueMicrotask:Jd===void 0?Kd:function(e){return Jd.resolve(null).then(e).catch(Xd)};function Xd(e){setTimeout(function(){throw e})}function Zd(e){return e===`head`}function Qd(e,t){var n=t,r=0;do{var i=n.nextSibling;if(e.removeChild(n),i&&i.nodeType===8)if(n=i.data,n===`/$`||n===`/&`){if(r===0){e.removeChild(i),Np(t);return}r--}else if(n===`$`||n===`$?`||n===`$~`||n===`$!`||n===`&`)r++;else if(n===`html`)pf(e.ownerDocument.documentElement);else if(n===`head`){n=e.ownerDocument.head,pf(n);for(var a=n.firstChild;a;){var o=a.nextSibling,s=a.nodeName;a[mt]||s===`SCRIPT`||s===`STYLE`||s===`LINK`&&a.rel.toLowerCase()===`stylesheet`||n.removeChild(a),a=o}}else n===`body`&&pf(e.ownerDocument.body);n=i}while(n);Np(t)}function $d(e,t){var n=e;e=0;do{var r=n.nextSibling;if(n.nodeType===1?t?(n._stashedDisplay=n.style.display,n.style.display=`none`):(n.style.display=n._stashedDisplay||``,n.getAttribute(`style`)===``&&n.removeAttribute(`style`)):n.nodeType===3&&(t?(n._stashedText=n.nodeValue,n.nodeValue=``):n.nodeValue=n._stashedText||``),r&&r.nodeType===8)if(n=r.data,n===`/$`){if(e===0)break;e--}else n!==`$`&&n!==`$?`&&n!==`$~`&&n!==`$!`||e++;n=r}while(n)}function ef(e){var t=e.firstChild;for(t&&t.nodeType===10&&(t=t.nextSibling);t;){var n=t;switch(t=t.nextSibling,n.nodeName){case`HTML`:case`HEAD`:case`BODY`:ef(n),ht(n);continue;case`SCRIPT`:case`STYLE`:continue;case`LINK`:if(n.rel.toLowerCase()===`stylesheet`)continue}e.removeChild(n)}}function tf(e,t,n,r){for(;e.nodeType===1;){var i=n;if(e.nodeName.toLowerCase()!==t.toLowerCase()){if(!r&&(e.nodeName!==`INPUT`||e.type!==`hidden`))break}else if(!r)if(t===`input`&&e.type===`hidden`){var a=i.name==null?null:``+i.name;if(i.type===`hidden`&&e.getAttribute(`name`)===a)return e}else return e;else if(!e[mt])switch(t){case`meta`:if(!e.hasAttribute(`itemprop`))break;return e;case`link`:if(a=e.getAttribute(`rel`),a===`stylesheet`&&e.hasAttribute(`data-precedence`)||a!==i.rel||e.getAttribute(`href`)!==(i.href==null||i.href===``?null:i.href)||e.getAttribute(`crossorigin`)!==(i.crossOrigin==null?null:i.crossOrigin)||e.getAttribute(`title`)!==(i.title==null?null:i.title))break;return e;case`style`:if(e.hasAttribute(`data-precedence`))break;return e;case`script`:if(a=e.getAttribute(`src`),(a!==(i.src==null?null:i.src)||e.getAttribute(`type`)!==(i.type==null?null:i.type)||e.getAttribute(`crossorigin`)!==(i.crossOrigin==null?null:i.crossOrigin))&&a&&e.hasAttribute(`async`)&&!e.hasAttribute(`itemprop`))break;return e;default:return e}if(e=cf(e.nextSibling),e===null)break}return null}function nf(e,t,n){if(t===``)return null;for(;e.nodeType!==3;)if((e.nodeType!==1||e.nodeName!==`INPUT`||e.type!==`hidden`)&&!n||(e=cf(e.nextSibling),e===null))return null;return e}function rf(e,t){for(;e.nodeType!==8;)if((e.nodeType!==1||e.nodeName!==`INPUT`||e.type!==`hidden`)&&!t||(e=cf(e.nextSibling),e===null))return null;return e}function af(e){return e.data===`$?`||e.data===`$~`}function of(e){return e.data===`$!`||e.data===`$?`&&e.ownerDocument.readyState!==`loading`}function sf(e,t){var n=e.ownerDocument;if(e.data===`$~`)e._reactRetry=t;else if(e.data!==`$?`||n.readyState!==`loading`)t();else{var r=function(){t(),n.removeEventListener(`DOMContentLoaded`,r)};n.addEventListener(`DOMContentLoaded`,r),e._reactRetry=r}}function cf(e){for(;e!=null;e=e.nextSibling){var t=e.nodeType;if(t===1||t===3)break;if(t===8){if(t=e.data,t===`$`||t===`$!`||t===`$?`||t===`$~`||t===`&`||t===`F!`||t===`F`)break;if(t===`/$`||t===`/&`)return null}}return e}var lf=null;function uf(e){e=e.nextSibling;for(var t=0;e;){if(e.nodeType===8){var n=e.data;if(n===`/$`||n===`/&`){if(t===0)return cf(e.nextSibling);t--}else n!==`$`&&n!==`$!`&&n!==`$?`&&n!==`$~`&&n!==`&`||t++}e=e.nextSibling}return null}function df(e){e=e.previousSibling;for(var t=0;e;){if(e.nodeType===8){var n=e.data;if(n===`$`||n===`$!`||n===`$?`||n===`$~`||n===`&`){if(t===0)return e;t--}else n!==`/$`&&n!==`/&`||t++}e=e.previousSibling}return null}function ff(e,t,n){switch(t=Bd(n),e){case`html`:if(e=t.documentElement,!e)throw Error(i(452));return e;case`head`:if(e=t.head,!e)throw Error(i(453));return e;case`body`:if(e=t.body,!e)throw Error(i(454));return e;default:throw Error(i(451))}}function pf(e){for(var t=e.attributes;t.length;)e.removeAttributeNode(t[0]);ht(e)}var mf=new Map,hf=new Set;function gf(e){return typeof e.getRootNode==`function`?e.getRootNode():e.nodeType===9?e:e.ownerDocument}var _f=A.d;A.d={f:vf,r:yf,D:Sf,C:Cf,L:wf,m:Tf,X:Df,S:Ef,M:Of};function vf(){var e=_f.f(),t=bu();return e||t}function yf(e){var t=gt(e);t!==null&&t.tag===5&&t.type===`form`?ws(t):_f.r(e)}var bf=typeof document>`u`?null:document;function xf(e,t,n){var r=bf;if(r&&typeof t==`string`&&t){var i=Rt(t);i=`link[rel="`+e+`"][href="`+i+`"]`,typeof n==`string`&&(i+=`[crossorigin="`+n+`"]`),hf.has(i)||(hf.add(i),e={rel:e,crossOrigin:n,href:t},r.querySelector(i)===null&&(t=r.createElement(`link`),Pd(t,`link`,e),yt(t),r.head.appendChild(t)))}}function Sf(e){_f.D(e),xf(`dns-prefetch`,e,null)}function Cf(e,t){_f.C(e,t),xf(`preconnect`,e,t)}function wf(e,t,n){_f.L(e,t,n);var r=bf;if(r&&e&&t){var i=`link[rel="preload"][as="`+Rt(t)+`"]`;t===`image`&&n&&n.imageSrcSet?(i+=`[imagesrcset="`+Rt(n.imageSrcSet)+`"]`,typeof n.imageSizes==`string`&&(i+=`[imagesizes="`+Rt(n.imageSizes)+`"]`)):i+=`[href="`+Rt(e)+`"]`;var a=i;switch(t){case`style`:a=Af(e);break;case`script`:a=Pf(e)}mf.has(a)||(e=h({rel:`preload`,href:t===`image`&&n&&n.imageSrcSet?void 0:e,as:t},n),mf.set(a,e),r.querySelector(i)!==null||t===`style`&&r.querySelector(jf(a))||t===`script`&&r.querySelector(Ff(a))||(t=r.createElement(`link`),Pd(t,`link`,e),yt(t),r.head.appendChild(t)))}}function Tf(e,t){_f.m(e,t);var n=bf;if(n&&e){var r=t&&typeof t.as==`string`?t.as:`script`,i=`link[rel="modulepreload"][as="`+Rt(r)+`"][href="`+Rt(e)+`"]`,a=i;switch(r){case`audioworklet`:case`paintworklet`:case`serviceworker`:case`sharedworker`:case`worker`:case`script`:a=Pf(e)}if(!mf.has(a)&&(e=h({rel:`modulepreload`,href:e},t),mf.set(a,e),n.querySelector(i)===null)){switch(r){case`audioworklet`:case`paintworklet`:case`serviceworker`:case`sharedworker`:case`worker`:case`script`:if(n.querySelector(Ff(a)))return}r=n.createElement(`link`),Pd(r,`link`,e),yt(r),n.head.appendChild(r)}}}function Ef(e,t,n){_f.S(e,t,n);var r=bf;if(r&&e){var i=vt(r).hoistableStyles,a=Af(e);t||=`default`;var o=i.get(a);if(!o){var s={loading:0,preload:null};if(o=r.querySelector(jf(a)))s.loading=5;else{e=h({rel:`stylesheet`,href:e,"data-precedence":t},n),(n=mf.get(a))&&Rf(e,n);var c=o=r.createElement(`link`);yt(c),Pd(c,`link`,e),c._p=new Promise(function(e,t){c.onload=e,c.onerror=t}),c.addEventListener(`load`,function(){s.loading|=1}),c.addEventListener(`error`,function(){s.loading|=2}),s.loading|=4,Lf(o,t,r)}o={type:`stylesheet`,instance:o,count:1,state:s},i.set(a,o)}}}function Df(e,t){_f.X(e,t);var n=bf;if(n&&e){var r=vt(n).hoistableScripts,i=Pf(e),a=r.get(i);a||(a=n.querySelector(Ff(i)),a||(e=h({src:e,async:!0},t),(t=mf.get(i))&&zf(e,t),a=n.createElement(`script`),yt(a),Pd(a,`link`,e),n.head.appendChild(a)),a={type:`script`,instance:a,count:1,state:null},r.set(i,a))}}function Of(e,t){_f.M(e,t);var n=bf;if(n&&e){var r=vt(n).hoistableScripts,i=Pf(e),a=r.get(i);a||(a=n.querySelector(Ff(i)),a||(e=h({src:e,async:!0,type:`module`},t),(t=mf.get(i))&&zf(e,t),a=n.createElement(`script`),yt(a),Pd(a,`link`,e),n.head.appendChild(a)),a={type:`script`,instance:a,count:1,state:null},r.set(i,a))}}function kf(e,t,n,r){var a=(a=fe.current)?gf(a):null;if(!a)throw Error(i(446));switch(e){case`meta`:case`title`:return null;case`style`:return typeof n.precedence==`string`&&typeof n.href==`string`?(t=Af(n.href),n=vt(a).hoistableStyles,r=n.get(t),r||(r={type:`style`,instance:null,count:0,state:null},n.set(t,r)),r):{type:`void`,instance:null,count:0,state:null};case`link`:if(n.rel===`stylesheet`&&typeof n.href==`string`&&typeof n.precedence==`string`){e=Af(n.href);var o=vt(a).hoistableStyles,s=o.get(e);if(s||(a=a.ownerDocument||a,s={type:`stylesheet`,instance:null,count:0,state:{loading:0,preload:null}},o.set(e,s),(o=a.querySelector(jf(e)))&&!o._p&&(s.instance=o,s.state.loading=5),mf.has(e)||(n={rel:`preload`,as:`style`,href:n.href,crossOrigin:n.crossOrigin,integrity:n.integrity,media:n.media,hrefLang:n.hrefLang,referrerPolicy:n.referrerPolicy},mf.set(e,n),o||Nf(a,e,n,s.state))),t&&r===null)throw Error(i(528,``));return s}if(t&&r!==null)throw Error(i(529,``));return null;case`script`:return t=n.async,n=n.src,typeof n==`string`&&t&&typeof t!=`function`&&typeof t!=`symbol`?(t=Pf(n),n=vt(a).hoistableScripts,r=n.get(t),r||(r={type:`script`,instance:null,count:0,state:null},n.set(t,r)),r):{type:`void`,instance:null,count:0,state:null};default:throw Error(i(444,e))}}function Af(e){return`href="`+Rt(e)+`"`}function jf(e){return`link[rel="stylesheet"][`+e+`]`}function Mf(e){return h({},e,{"data-precedence":e.precedence,precedence:null})}function Nf(e,t,n,r){e.querySelector(`link[rel="preload"][as="style"][`+t+`]`)?r.loading=1:(t=e.createElement(`link`),r.preload=t,t.addEventListener(`load`,function(){return r.loading|=1}),t.addEventListener(`error`,function(){return r.loading|=2}),Pd(t,`link`,n),yt(t),e.head.appendChild(t))}function Pf(e){return`[src="`+Rt(e)+`"]`}function Ff(e){return`script[async]`+e}function If(e,t,n){if(t.count++,t.instance===null)switch(t.type){case`style`:var r=e.querySelector(`style[data-href~="`+Rt(n.href)+`"]`);if(r)return t.instance=r,yt(r),r;var a=h({},n,{"data-href":n.href,"data-precedence":n.precedence,href:null,precedence:null});return r=(e.ownerDocument||e).createElement(`style`),yt(r),Pd(r,`style`,a),Lf(r,n.precedence,e),t.instance=r;case`stylesheet`:a=Af(n.href);var o=e.querySelector(jf(a));if(o)return t.state.loading|=4,t.instance=o,yt(o),o;r=Mf(n),(a=mf.get(a))&&Rf(r,a),o=(e.ownerDocument||e).createElement(`link`),yt(o);var s=o;return s._p=new Promise(function(e,t){s.onload=e,s.onerror=t}),Pd(o,`link`,r),t.state.loading|=4,Lf(o,n.precedence,e),t.instance=o;case`script`:return o=Pf(n.src),(a=e.querySelector(Ff(o)))?(t.instance=a,yt(a),a):(r=n,(a=mf.get(o))&&(r=h({},n),zf(r,a)),e=e.ownerDocument||e,a=e.createElement(`script`),yt(a),Pd(a,`link`,r),e.head.appendChild(a),t.instance=a);case`void`:return null;default:throw Error(i(443,t.type))}else t.type===`stylesheet`&&!(t.state.loading&4)&&(r=t.instance,t.state.loading|=4,Lf(r,n.precedence,e));return t.instance}function Lf(e,t,n){for(var r=n.querySelectorAll(`link[rel="stylesheet"][data-precedence],style[data-precedence]`),i=r.length?r[r.length-1]:null,a=i,o=0;o<r.length;o++){var s=r[o];if(s.dataset.precedence===t)a=s;else if(a!==i)break}a?a.parentNode.insertBefore(e,a.nextSibling):(t=n.nodeType===9?n.head:n,t.insertBefore(e,t.firstChild))}function Rf(e,t){e.crossOrigin??=t.crossOrigin,e.referrerPolicy??=t.referrerPolicy,e.title??=t.title}function zf(e,t){e.crossOrigin??=t.crossOrigin,e.referrerPolicy??=t.referrerPolicy,e.integrity??=t.integrity}var Bf=null;function Vf(e,t,n){if(Bf===null){var r=new Map,i=Bf=new Map;i.set(n,r)}else i=Bf,r=i.get(n),r||(r=new Map,i.set(n,r));if(r.has(e))return r;for(r.set(e,null),n=n.getElementsByTagName(e),i=0;i<n.length;i++){var a=n[i];if(!(a[mt]||a[st]||e===`link`&&a.getAttribute(`rel`)===`stylesheet`)&&a.namespaceURI!==`http://www.w3.org/2000/svg`){var o=a.getAttribute(t)||``;o=e+o;var s=r.get(o);s?s.push(a):r.set(o,[a])}}return r}function Hf(e,t,n){e=e.ownerDocument||e,e.head.insertBefore(n,t===`title`?e.querySelector(`head > title`):null)}function Uf(e,t,n){if(n===1||t.itemProp!=null)return!1;switch(e){case`meta`:case`title`:return!0;case`style`:if(typeof t.precedence!=`string`||typeof t.href!=`string`||t.href===``)break;return!0;case`link`:if(typeof t.rel!=`string`||typeof t.href!=`string`||t.href===``||t.onLoad||t.onError)break;switch(t.rel){case`stylesheet`:return e=t.disabled,typeof t.precedence==`string`&&e==null;default:return!0}case`script`:if(t.async&&typeof t.async!=`function`&&typeof t.async!=`symbol`&&!t.onLoad&&!t.onError&&t.src&&typeof t.src==`string`)return!0}return!1}function Wf(e){return!(e.type===`stylesheet`&&!(e.state.loading&3))}function Gf(e,t,n,r){if(n.type===`stylesheet`&&(typeof r.media!=`string`||!1!==matchMedia(r.media).matches)&&!(n.state.loading&4)){if(n.instance===null){var i=Af(r.href),a=t.querySelector(jf(i));if(a){t=a._p,typeof t==`object`&&t&&typeof t.then==`function`&&(e.count++,e=Jf.bind(e),t.then(e,e)),n.state.loading|=4,n.instance=a,yt(a);return}a=t.ownerDocument||t,r=Mf(r),(i=mf.get(i))&&Rf(r,i),a=a.createElement(`link`),yt(a);var o=a;o._p=new Promise(function(e,t){o.onload=e,o.onerror=t}),Pd(a,`link`,r),n.instance=a}e.stylesheets===null&&(e.stylesheets=new Map),e.stylesheets.set(n,t),(t=n.state.preload)&&!(n.state.loading&3)&&(e.count++,n=Jf.bind(e),t.addEventListener(`load`,n),t.addEventListener(`error`,n))}}var Kf=0;function qf(e,t){return e.stylesheets&&e.count===0&&Xf(e,e.stylesheets),0<e.count||0<e.imgCount?function(n){var r=setTimeout(function(){if(e.stylesheets&&Xf(e,e.stylesheets),e.unsuspend){var t=e.unsuspend;e.unsuspend=null,t()}},6e4+t);0<e.imgBytes&&Kf===0&&(Kf=62500*Ld());var i=setTimeout(function(){if(e.waitingForImages=!1,e.count===0&&(e.stylesheets&&Xf(e,e.stylesheets),e.unsuspend)){var t=e.unsuspend;e.unsuspend=null,t()}},(e.imgBytes>Kf?50:800)+t);return e.unsuspend=n,function(){e.unsuspend=null,clearTimeout(r),clearTimeout(i)}}:null}function Jf(){if(this.count--,this.count===0&&(this.imgCount===0||!this.waitingForImages)){if(this.stylesheets)Xf(this,this.stylesheets);else if(this.unsuspend){var e=this.unsuspend;this.unsuspend=null,e()}}}var Yf=null;function Xf(e,t){e.stylesheets=null,e.unsuspend!==null&&(e.count++,Yf=new Map,t.forEach(Zf,e),Yf=null,Jf.call(e))}function Zf(e,t){if(!(t.state.loading&4)){var n=Yf.get(e);if(n)var r=n.get(null);else{n=new Map,Yf.set(e,n);for(var i=e.querySelectorAll(`link[data-precedence],style[data-precedence]`),a=0;a<i.length;a++){var o=i[a];(o.nodeName===`LINK`||o.getAttribute(`media`)!==`not all`)&&(n.set(o.dataset.precedence,o),r=o)}r&&n.set(null,r)}i=t.instance,o=i.getAttribute(`data-precedence`),a=n.get(o)||r,a===r&&n.set(null,i),n.set(o,i),this.count++,r=Jf.bind(this),i.addEventListener(`load`,r),i.addEventListener(`error`,r),a?a.parentNode.insertBefore(i,a.nextSibling):(e=e.nodeType===9?e.head:e,e.insertBefore(i,e.firstChild)),t.state.loading|=4}}var Qf={$$typeof:C,Provider:null,Consumer:null,_currentValue:se,_currentValue2:se,_threadCount:0};function $f(e,t,n,r,i,a,o,s,c){this.tag=1,this.containerInfo=e,this.pingCache=this.current=this.pendingChildren=null,this.timeoutHandle=-1,this.callbackNode=this.next=this.pendingContext=this.context=this.cancelPendingCommit=null,this.callbackPriority=0,this.expirationTimes=Xe(-1),this.entangledLanes=this.shellSuspendCounter=this.errorRecoveryDisabledLanes=this.expiredLanes=this.warmLanes=this.pingedLanes=this.suspendedLanes=this.pendingLanes=0,this.entanglements=Xe(0),this.hiddenUpdates=Xe(null),this.identifierPrefix=r,this.onUncaughtError=i,this.onCaughtError=a,this.onRecoverableError=o,this.pooledCache=null,this.pooledCacheLanes=0,this.formState=c,this.incompleteTransitions=new Map}function ep(e,t,n,r,i,a,o,s,c,l,u,d){return e=new $f(e,t,n,o,c,l,u,d,s),t=1,!0===a&&(t|=24),a=ai(3,null,null,t),e.current=a,a.stateNode=e,t=ia(),t.refCount++,e.pooledCache=t,t.refCount++,a.memoizedState={element:r,isDehydrated:n,cache:t},La(a),e}function tp(e){return e?(e=ri,e):ri}function np(e,t,n,r,i,a){i=tp(i),r.context===null?r.context=i:r.pendingContext=i,r=za(t),r.payload={element:n},a=a===void 0?null:a,a!==null&&(r.callback=a),n=Ba(e,r,t),n!==null&&(hu(n,e,t),Va(n,e,t))}function rp(e,t){if(e=e.memoizedState,e!==null&&e.dehydrated!==null){var n=e.retryLane;e.retryLane=n!==0&&n<t?n:t}}function ip(e,t){rp(e,t),(e=e.alternate)&&rp(e,t)}function ap(e){if(e.tag===13||e.tag===31){var t=ei(e,67108864);t!==null&&hu(t,e,67108864),ip(e,67108864)}}function op(e){if(e.tag===13||e.tag===31){var t=pu();t=nt(t);var n=ei(e,t);n!==null&&hu(n,e,t),ip(e,t)}}var sp=!0;function cp(e,t,n,r){var i=k.T;k.T=null;var a=A.p;try{A.p=2,up(e,t,n,r)}finally{A.p=a,k.T=i}}function lp(e,t,n,r){var i=k.T;k.T=null;var a=A.p;try{A.p=8,up(e,t,n,r)}finally{A.p=a,k.T=i}}function up(e,t,n,r){if(sp){var i=dp(r);if(i===null)wd(e,t,r,fp,n),Cp(e,r);else if(Tp(i,e,t,n,r))r.stopPropagation();else if(Cp(e,r),t&4&&-1<Sp.indexOf(e)){for(;i!==null;){var a=gt(i);if(a!==null)switch(a.tag){case 3:if(a=a.stateNode,a.current.memoizedState.isDehydrated){var o=Ge(a.pendingLanes);if(o!==0){var s=a;for(s.pendingLanes|=2,s.entangledLanes|=2;o;){var c=1<<31-Be(o);s.entanglements[1]|=c,o&=~c}rd(a),!(K&6)&&(tu=Oe()+500,id(0,!1))}}break;case 31:case 13:s=ei(a,2),s!==null&&hu(s,a,2),bu(),ip(a,2)}if(a=dp(r),a===null&&wd(e,t,r,fp,n),a===i)break;i=a}i!==null&&r.stopPropagation()}else wd(e,t,r,null,n)}}function dp(e){return e=tn(e),pp(e)}var fp=null;function pp(e){if(fp=null,e=R(e),e!==null){var t=o(e);if(t===null)e=null;else{var n=t.tag;if(n===13){if(e=s(t),e!==null)return e;e=null}else if(n===31){if(e=c(t),e!==null)return e;e=null}else if(n===3){if(t.stateNode.current.memoizedState.isDehydrated)return t.tag===3?t.stateNode.containerInfo:null;e=null}else t!==e&&(e=null)}}return fp=e,null}function mp(e){switch(e){case`beforetoggle`:case`cancel`:case`click`:case`close`:case`contextmenu`:case`copy`:case`cut`:case`auxclick`:case`dblclick`:case`dragend`:case`dragstart`:case`drop`:case`focusin`:case`focusout`:case`input`:case`invalid`:case`keydown`:case`keypress`:case`keyup`:case`mousedown`:case`mouseup`:case`paste`:case`pause`:case`play`:case`pointercancel`:case`pointerdown`:case`pointerup`:case`ratechange`:case`reset`:case`resize`:case`seeked`:case`submit`:case`toggle`:case`touchcancel`:case`touchend`:case`touchstart`:case`volumechange`:case`change`:case`selectionchange`:case`textInput`:case`compositionstart`:case`compositionend`:case`compositionupdate`:case`beforeblur`:case`afterblur`:case`beforeinput`:case`blur`:case`fullscreenchange`:case`focus`:case`hashchange`:case`popstate`:case`select`:case`selectstart`:return 2;case`drag`:case`dragenter`:case`dragexit`:case`dragleave`:case`dragover`:case`mousemove`:case`mouseout`:case`mouseover`:case`pointermove`:case`pointerout`:case`pointerover`:case`scroll`:case`touchmove`:case`wheel`:case`mouseenter`:case`mouseleave`:case`pointerenter`:case`pointerleave`:return 8;case`message`:switch(ke()){case Ae:return 2;case je:return 8;case Me:case Ne:return 32;case Pe:return 268435456;default:return 32}default:return 32}}var hp=!1,gp=null,_p=null,vp=null,yp=new Map,bp=new Map,xp=[],Sp=`mousedown mouseup touchcancel touchend touchstart auxclick dblclick pointercancel pointerdown pointerup dragend dragstart drop compositionend compositionstart keydown keypress keyup input textInput copy cut paste click change contextmenu reset`.split(` `);function Cp(e,t){switch(e){case`focusin`:case`focusout`:gp=null;break;case`dragenter`:case`dragleave`:_p=null;break;case`mouseover`:case`mouseout`:vp=null;break;case`pointerover`:case`pointerout`:yp.delete(t.pointerId);break;case`gotpointercapture`:case`lostpointercapture`:bp.delete(t.pointerId)}}function wp(e,t,n,r,i,a){return e===null||e.nativeEvent!==a?(e={blockedOn:t,domEventName:n,eventSystemFlags:r,nativeEvent:a,targetContainers:[i]},t!==null&&(t=gt(t),t!==null&&ap(t)),e):(e.eventSystemFlags|=r,t=e.targetContainers,i!==null&&t.indexOf(i)===-1&&t.push(i),e)}function Tp(e,t,n,r,i){switch(t){case`focusin`:return gp=wp(gp,e,t,n,r,i),!0;case`dragenter`:return _p=wp(_p,e,t,n,r,i),!0;case`mouseover`:return vp=wp(vp,e,t,n,r,i),!0;case`pointerover`:var a=i.pointerId;return yp.set(a,wp(yp.get(a)||null,e,t,n,r,i)),!0;case`gotpointercapture`:return a=i.pointerId,bp.set(a,wp(bp.get(a)||null,e,t,n,r,i)),!0}return!1}function Ep(e){var t=R(e.target);if(t!==null){var n=o(t);if(n!==null){if(t=n.tag,t===13){if(t=s(n),t!==null){e.blockedOn=t,at(e.priority,function(){op(n)});return}}else if(t===31){if(t=c(n),t!==null){e.blockedOn=t,at(e.priority,function(){op(n)});return}}else if(t===3&&n.stateNode.current.memoizedState.isDehydrated){e.blockedOn=n.tag===3?n.stateNode.containerInfo:null;return}}}e.blockedOn=null}function Dp(e){if(e.blockedOn!==null)return!1;for(var t=e.targetContainers;0<t.length;){var n=dp(e.nativeEvent);if(n===null){n=e.nativeEvent;var r=new n.constructor(n.type,n);en=r,n.target.dispatchEvent(r),en=null}else return t=gt(n),t!==null&&ap(t),e.blockedOn=n,!1;t.shift()}return!0}function Op(e,t,n){Dp(e)&&n.delete(t)}function kp(){hp=!1,gp!==null&&Dp(gp)&&(gp=null),_p!==null&&Dp(_p)&&(_p=null),vp!==null&&Dp(vp)&&(vp=null),yp.forEach(Op),bp.forEach(Op)}function Ap(e,n){e.blockedOn===n&&(e.blockedOn=null,hp||(hp=!0,t.unstable_scheduleCallback(t.unstable_NormalPriority,kp)))}var jp=null;function Mp(e){jp!==e&&(jp=e,t.unstable_scheduleCallback(t.unstable_NormalPriority,function(){jp===e&&(jp=null);for(var t=0;t<e.length;t+=3){var n=e[t],r=e[t+1],i=e[t+2];if(typeof r!=`function`){if(pp(r||n)===null)continue;break}var a=gt(n);a!==null&&(e.splice(t,3),t-=3,Ss(a,{pending:!0,data:i,method:n.method,action:r},r,i))}}))}function Np(e){function t(t){return Ap(t,e)}gp!==null&&Ap(gp,e),_p!==null&&Ap(_p,e),vp!==null&&Ap(vp,e),yp.forEach(t),bp.forEach(t);for(var n=0;n<xp.length;n++){var r=xp[n];r.blockedOn===e&&(r.blockedOn=null)}for(;0<xp.length&&(n=xp[0],n.blockedOn===null);)Ep(n),n.blockedOn===null&&xp.shift();if(n=(e.ownerDocument||e).$$reactFormReplay,n!=null)for(r=0;r<n.length;r+=3){var i=n[r],a=n[r+1],o=i[ct]||null;if(typeof a==`function`)o||Mp(n);else if(o){var s=null;if(a&&a.hasAttribute(`formAction`)){if(i=a,o=a[ct]||null)s=o.formAction;else if(pp(i)!==null)continue}else s=o.action;typeof s==`function`?n[r+1]=s:(n.splice(r,3),r-=3),Mp(n)}}}function Pp(){function e(e){e.canIntercept&&e.info===`react-transition`&&e.intercept({handler:function(){return new Promise(function(e){return i=e})},focusReset:`manual`,scroll:`manual`})}function t(){i!==null&&(i(),i=null),r||setTimeout(n,20)}function n(){if(!r&&!navigation.transition){var e=navigation.currentEntry;e&&e.url!=null&&navigation.navigate(e.url,{state:e.getState(),info:`react-transition`,history:`replace`})}}if(typeof navigation==`object`){var r=!1,i=null;return navigation.addEventListener(`navigate`,e),navigation.addEventListener(`navigatesuccess`,t),navigation.addEventListener(`navigateerror`,t),setTimeout(n,100),function(){r=!0,navigation.removeEventListener(`navigate`,e),navigation.removeEventListener(`navigatesuccess`,t),navigation.removeEventListener(`navigateerror`,t),i!==null&&(i(),i=null)}}}function Fp(e){this._internalRoot=e}Ip.prototype.render=Fp.prototype.render=function(e){var t=this._internalRoot;if(t===null)throw Error(i(409));var n=t.current;np(n,pu(),e,t,null,null)},Ip.prototype.unmount=Fp.prototype.unmount=function(){var e=this._internalRoot;if(e!==null){this._internalRoot=null;var t=e.containerInfo;np(e.current,2,null,e,null,null),bu(),t[lt]=null}};function Ip(e){this._internalRoot=e}Ip.prototype.unstable_scheduleHydration=function(e){if(e){var t=it();e={blockedOn:null,target:e,priority:t};for(var n=0;n<xp.length&&t!==0&&t<xp[n].priority;n++);xp.splice(n,0,e),n===0&&Ep(e)}};var Lp=n.version;if(Lp!==`19.2.7`)throw Error(i(527,Lp,`19.2.7`));A.findDOMNode=function(e){var t=e._reactInternals;if(t===void 0)throw typeof e.render==`function`?Error(i(188)):(e=Object.keys(e).join(`,`),Error(i(268,e)));return e=d(t),e=e===null?null:p(e),e=e===null?null:e.stateNode,e};var Rp={bundleType:0,version:`19.2.7`,rendererPackageName:`react-dom`,currentDispatcherRef:k,reconcilerVersion:`19.2.7`};if(typeof __REACT_DEVTOOLS_GLOBAL_HOOK__<`u`){var zp=__REACT_DEVTOOLS_GLOBAL_HOOK__;if(!zp.isDisabled&&zp.supportsFiber)try{Le=zp.inject(Rp),Re=zp}catch{}}e.createRoot=function(e,t){if(!a(e))throw Error(i(299));var n=!1,r=``,o=Gs,s=Ks,c=qs;return t!=null&&(!0===t.unstable_strictMode&&(n=!0),t.identifierPrefix!==void 0&&(r=t.identifierPrefix),t.onUncaughtError!==void 0&&(o=t.onUncaughtError),t.onCaughtError!==void 0&&(s=t.onCaughtError),t.onRecoverableError!==void 0&&(c=t.onRecoverableError)),t=ep(e,1,!1,null,null,n,r,null,o,s,c,Pp),e[lt]=t.current,Sd(e),new Fp(t)}})),g=o(((e,t)=>{function n(){if(!(typeof __REACT_DEVTOOLS_GLOBAL_HOOK__>`u`||typeof __REACT_DEVTOOLS_GLOBAL_HOOK__.checkDCE!=`function`))try{__REACT_DEVTOOLS_GLOBAL_HOOK__.checkDCE(n)}catch(e){console.error(e)}}n(),t.exports=h()})),_=o((e=>{var t=Symbol.for(`react.transitional.element`),n=Symbol.for(`react.fragment`);function r(e,n,r){var i=null;if(r!==void 0&&(i=``+r),n.key!==void 0&&(i=``+n.key),`key`in n)for(var a in r={},n)a!==`key`&&(r[a]=n[a]);else r=n;return n=r.ref,{$$typeof:t,type:e,key:i,ref:n===void 0?null:n,props:r}}e.Fragment=n,e.jsx=r,e.jsxs=r})),v=o(((e,t)=>{t.exports=_()})),y=c(g(),1),b=c(u(),1),x=v();function S(e,t,n){let r=2*t*n;if(r<=1e-9)return 0;let i=(t**2+n**2-e**2)/r;return 180/Math.PI*Math.acos(Math.max(-1,Math.min(1,i)))}function C(e,t){return Math.sqrt((t[0]-e[0])**2+(t[1]-e[1])**2)}function w(e,t){return e[0]<t[0]?e[1]<t[1]?2:4:e[1]<t[1]?1:3}var T=[0,0];function E({value:e,min:t=-1/0,max:n=1/0,step:r=1,size:i=58,degreesPerStep:a=12,accent:o=`#f2cc60`,label:s,sublabel:c,displayValue:l,compact:u=!1,onChange:d,onSpin:f,onFocusDial:p}){let m=(0,b.useRef)(null),[h,g]=(0,b.useState)(!1),[_,v]=(0,b.useState)(()=>(Number(e)||0)*a%360),[y,E]=(0,b.useState)(!1),[D,O]=(0,b.useState)(``),ee=(0,b.useRef)({active:!1,pointerId:null,quad:void 0,lastAngle:0,lastRelPoint:[0,0],clockwiseHistory:[],degree:(Number(e)||0)*a%360,stepCarryDeg:0,liveValue:e});ee.current.liveValue=e;let te=(0,b.useCallback)(e=>{let i=Math.round(e/r)*r;return Math.max(t,Math.min(n,i))},[t,n,r]),ne=(0,b.useCallback)(e=>{if(y||e.button!==void 0&&e.button!==0)return;let t=m.current;if(!t)return;e.preventDefault(),e.stopPropagation(),p&&p();let n=t.getBoundingClientRect(),r=Math.max(10,n.width/2),i=[n.left+n.width/2,n.top+n.height/2],a=[r,0],o=[e.clientX-i[0],e.clientY-i[1]],s=w(o,T),c=S(C(a,o),r,C(o,T)),l=s===1||s===2?360-c:c,u=ee.current;u.active=!0,u.pointerId=e.pointerId,u.quad=s,u.lastAngle=l,u.lastRelPoint=o,u.clockwiseHistory=[],u.stepCarryDeg=0;try{t.setPointerCapture(e.pointerId)}catch{}g(!0)},[y,p]),re=(0,b.useCallback)(e=>{let t=ee.current;if(!t.active||e.pointerId!==t.pointerId)return;let n=m.current;if(!n)return;let i=n.getBoundingClientRect(),o=Math.max(10,i.width/2),s=[i.left+i.width/2,i.top+i.height/2],c=[o,0],l=[e.clientX-s[0],e.clientY-s[1]],u=C(l,T);if(u<5)return;let p=t.quad,h=w(l,T),g=S(C(c,l),o,u),_=h===1||h===2?360-g:g,y=_-t.lastAngle;if(Math.abs(y)<.02)return;let b=y>0?1:-1;if(h!==p&&(p===1&&h===3||p===3&&h===1)){let e=t.clockwiseHistory.slice(0,5).reduce((e,t)=>e+t,0);b=e<0?-1:e>0?1:t.clockwiseHistory.length>0?t.clockwiseHistory[0]:p===1&&h===3?1:-1}t.clockwiseHistory.unshift(b),t.clockwiseHistory.length>16&&(t.clockwiseHistory.length=16);let x=C(t.lastRelPoint,l),E=C(t.lastRelPoint,T),D=u,O=S(x,E,D)*b,ne=t.lastRelPoint;if(t.quad=h,t.lastAngle=_,t.lastRelPoint=l,!Number.isFinite(O)||O===0)return;t.degree+=O,v(t.degree);let re=e.shiftKey?10:1,ie=e.altKey?a*2.2:a;t.stepCarryDeg+=O;let ae=Math.trunc(t.stepCarryDeg/ie);if(ae!==0){t.stepCarryDeg-=ae*ie;let e=te(t.liveValue+ae*r*re);e!==t.liveValue&&(t.liveValue=e,d&&d(e))}f&&f({degree:t.degree,clockwise:b,lastPoint:ne,dxcenter:D,delta:O})},[te,a,d,f,r]),ie=(0,b.useCallback)(e=>{let t=ee.current;if(!t.active)return;t.active=!1,g(!1);let n=m.current;if(n&&e&&e.pointerId!==void 0)try{n.hasPointerCapture(e.pointerId)&&n.releasePointerCapture(e.pointerId)}catch{}},[]),ae=(0,b.useCallback)(t=>{let n=te(e+t*r);ee.current.degree+=t*a,v(ee.current.degree),n!==e&&d&&d(n)},[te,a,d,r,e]),oe=(0,b.useCallback)(t=>{if(y)return;let n=t.shiftKey?10:1;t.key===`ArrowRight`||t.key===`ArrowUp`?(t.preventDefault(),ae(1*n)):t.key===`ArrowLeft`||t.key===`ArrowDown`?(t.preventDefault(),ae(-1*n)):t.key===`PageUp`?(t.preventDefault(),ae(10*n)):t.key===`PageDown`?(t.preventDefault(),ae(-10*n)):t.key===`Enter`&&(t.preventDefault(),O(String(e)),E(!0))},[y,ae,e]),k=(0,b.useCallback)(e=>{y||Math.abs(e.deltaY)<1&&Math.abs(e.deltaX)<1||(e.preventDefault(),ae(((e.deltaY||e.deltaX)<0?1:-1)*(e.shiftKey?10:1)))},[y,ae]),A=(0,b.useCallback)(()=>{E(!1);let t=Number(D.trim());if(Number.isFinite(t)){let n=te(t);n!==e&&d&&d(n)}},[te,D,d,e]),se=u?16:24,ce=[],j=(_%360+360)%360;for(let e=0;e<se;e++){let t=e/se*360,n=(t-90)*Math.PI/180,r=e%4==0,i=r?41.5:43.2,a=r?47.8:46.5,o=50+i*Math.cos(n),s=50+i*Math.sin(n),c=50+a*Math.cos(n),l=50+a*Math.sin(n),u=Math.abs((t-j+540)%360-180)<360/se*.85;ce.push({x1:o,y1:s,x2:c,y2:l,major:r,activeTick:u})}return(0,x.jsxs)(`div`,{className:`rotary-dial-wrap ${u?`is-compact`:``} ${h?`is-spinning`:``}`,style:{"--dial-accent":o},children:[s&&(0,x.jsx)(`div`,{className:`rotary-dial-label`,children:s}),(0,x.jsxs)(`div`,{ref:m,className:`rotary-dial-surface`,style:{width:`${i}px`,height:`${i}px`},role:`spinbutton`,tabIndex:0,"aria-label":typeof s==`string`?s:`Rotary dial`,"aria-valuenow":e,title:`Spin continuously in either direction · Shift+spin = 10× · Double-click number to type`,onPointerDown:ne,onPointerMove:re,onPointerUp:ie,onPointerCancel:ie,onKeyDown:oe,onWheel:k,onDoubleClick:t=>{t.stopPropagation(),O(String(e)),E(!0)},children:[(0,x.jsxs)(`svg`,{viewBox:`0 0 100 100`,className:`rotary-dial-svg`,"aria-hidden":`true`,children:[(0,x.jsx)(`circle`,{cx:`50`,cy:`50`,r:`39`,fill:`none`,stroke:`rgba(139, 148, 158, 0.16)`,strokeWidth:`1.4`}),ce.map((e,t)=>(0,x.jsx)(`line`,{x1:e.x1,y1:e.y1,x2:e.x2,y2:e.y2,stroke:e.activeTick?o:e.major?`rgba(201, 209, 217, 0.34)`:`rgba(139, 148, 158, 0.2)`,strokeWidth:e.activeTick?`2.2`:e.major?`1.4`:`1.0`,strokeLinecap:`round`},t)),(0,x.jsx)(`circle`,{cx:`50`,cy:`50`,r:`34`,fill:`rgba(13, 18, 28, 0.96)`,stroke:h?o:`rgba(240, 246, 252, 0.18)`,strokeWidth:h?`2`:`1.2`}),(0,x.jsxs)(`g`,{transform:`rotate(${_.toFixed(2)} 50 50)`,children:[(0,x.jsx)(`line`,{x1:`50`,y1:`26`,x2:`50`,y2:`17`,stroke:o,strokeWidth:`2.8`,strokeLinecap:`round`}),(0,x.jsx)(`circle`,{cx:`50`,cy:`24.5`,r:`2`,fill:o})]})]}),y?(0,x.jsx)(`input`,{type:`text`,className:`rotary-dial-inline-input`,value:D,autoFocus:!0,onChange:e=>O(e.target.value),onBlur:A,onKeyDown:e=>{e.stopPropagation(),e.key===`Enter`&&A(),e.key===`Escape`&&E(!1)}}):(0,x.jsx)(`div`,{className:`rotary-dial-center-readout`,children:l===void 0?e:l})]}),c&&(0,x.jsx)(`div`,{className:`rotary-dial-sublabel`,children:c})]})}var D=new class{constructor(){this.registry=new Map}register(e,t){if(this.registry.has(e)){if(this.registry.get(e)===t)return;console.warn(`ProcessRegistry: Overwriting process '${e}'.`)}this.registry.set(e,t)}get(e){if(!this.registry.has(e))throw Error(`ProcessRegistry: Process '${e}' not found.`);return this.registry.get(e)}},O=class{constructor(e,t={}){this.runtime=e,this.options={limbCount:8,fpBits:128,pbaType:`ORDINAL_BASE2`,formulaOpcode:0,maxBins:8192,...t}}_generateExp2LUT(e,t){1n<<BigInt(e);function n(t){let n=t<<BigInt(e),r=t,i=r+n/r>>1n;for(;i<r;)r=i,i=r+n/r>>1n;return r}let r=2n<<BigInt(e),i=new Uint32Array(e*t);for(let a=0;a<e;a++){r=n(r);let e=r;for(let n=0;n<t;n++)i[a*t+n]=Number(e&4294967295n),e>>=32n}return i}compile(e,t=1,n=null,r=null){let i=this._linearSort(e),{uniforms:a,workgroup_vars:o,required_libs:s,heap_map:c,heap_gen_id:l}=this._allocateResources(i,r);this.opcodeMap||this.generateMegakernel();let u=new Uint32Array(i.length*8);for(let e=0;e<i.length;e++){let t=i[e],n=typeof t.process==`string`?t.process:t.process.constructor.name,r=this.opcodeMap.get(n);if(!r)throw Error(`Opcode not found for process: ${n}`);let a=e*8;u[a+0]=r;let o=2,s=t.process.getResources(t.params||{}),l=(e,n,r,i)=>e?Array.isArray(e)?e[i]||`${t.id}_${r.name}`:typeof e==`string`&&n.length===1?e:typeof e==`object`&&e[r.name]||`${t.id}_${r.name}`:`${t.id}_${r.name}`;if(s.bindings){let e=s.bindings.filter(e=>e.role===`input`),n=s.bindings.filter(e=>e.role===`output`);n.forEach((e,r)=>{let i=l(t.outputs,n,e,r);u[a+1]=c.get(i).heap_index}),e.forEach((n,r)=>{let i=l(t.inputs,e,n,r);u[a+o]=c.get(i).heap_index,o++})}t.id.includes(`matMul_0`),s.uniforms&&s.uniforms.forEach(e=>{u[a+o]=t.params[e.name],o++})}let d=i[i.length-1];if(n){let e=i.find(e=>e.id===n||e.outputs===n||Array.isArray(e.outputs)&&e.outputs.includes(n));e&&(d=e)}let f=d.process.getResources(d.params||{}).bindings.find(e=>e.role===`output`),p=`${d.id}.${f.name}`,m=null;for(let[e,t]of c.entries())if(t.logical_names&&t.logical_names.includes(p)){m={external_id:e,heap_index:t.heap_index,size:t.size||1};break}if(n)for(let[e,t]of c.entries());return{instructions:u,heap_map:c,uniforms:a,final_output_var:m,heap_gen_id:l,instruction_count:i.length,exp2_lut_buffer:this._generateExp2LUT(this.options.fpBits,this.options.limbCount),required_libs:s}}_linearSort(e){return e.map(e=>({...e,process:new(D.get(e.process))}))}_allocateResources(e,t=null){let n=new Map,r=t?new Map(t):new Map,i=new Map,a=new Map;a.set(`wg_current_opcode`,{name:`wg_current_opcode`,type:`u32`});let o=new Set,s=0;if(t){let e=Array.from(t.values()).map(e=>e.heap_index+e.size);s=e.length>0?Math.max(...e):0}for(let t of e){let e={...this.options,...t.params||{}},c=t.process.getResources(e);if(c.libs&&c.libs.forEach(e=>o.add(e)),c.bindings){let e=c.bindings.filter(e=>e.role===`input`),i=c.bindings.filter(e=>e.role===`output`),a=(e,n,r,i)=>e?Array.isArray(e)?e[i]||`${t.id}_${r.name}`:typeof e==`string`&&n.length===1?e:typeof e==`object`&&e[r.name]||`${t.id}_${r.name}`:`${t.id}_${r.name}`,o=(e,i,o,c)=>{let l=a(o,c,e,i);if(!r.has(l)){let t=e.size||1;r.set(l,{...e,external_id:l,heap_index:s,logical_names:[],size:t}),s+=t}let u=`${t.id}.${e.name}`,d=r.get(l);d.logical_names.push(u);let f=d.heap_index,p=d.size;n.set(u,`(${f}u * BATCH_SIZE * LIMB_COUNT + job_id * ${p}u * LIMB_COUNT)`)};e.forEach((n,r)=>o(n,r,t.inputs,e)),i.forEach((e,n)=>o(e,n,t.outputs,i))}if(c.uniforms)for(let e of c.uniforms){let r=`${t.id}.${e.name}`;n.set(r,e.name),i.has(e.name)||i.set(e.name,{...e,value:t.params[e.name]})}if(c.workgroup_vars)for(let e of c.workgroup_vars)a.has(e.name)||a.set(e.name,e),n.set(e.name,e.name)}return{heap_map:r,uniforms:i,workgroup_vars:a,resource_map:n,required_libs:o,heap_gen_id:s}}generateMegakernel(e=null){let t=Array.from(new Set(D.registry.values()));if(e){let n=new Set,r=Array.isArray(e)?e:e.nodes||[];for(let e of r)if(typeof e.process==`string`){let t=D.get(e.process);t&&n.add(t.name)}else n.add(e.process.constructor.name);t=t.filter(e=>n.has(e.name))}let n=new Set,r=``,i=`
    let thread_idx = local_id.x;
    let global_job_id = workgroup_id.x * 256u + local_id.x; // Optional for fallback
    let job_id = workgroup_id.x;
    if (job_id >= BATCH_SIZE) { return; }
    
    for (var inst_idx = 0u; inst_idx < instruction_count; inst_idx = inst_idx + 1u) {
        let op_ptr = inst_idx * 8u;
        
        if (local_id.x == 0u) {
            wg_current_opcode = INSTRUCTIONS[op_ptr];
        }
        workgroupBarrier();
        
        let opcode = workgroupUniformLoad(&wg_current_opcode);
        
        
        switch (opcode) {
`,a=1;this.opcodeMap=new Map;for(let e of t){let t=new e;this.opcodeMap.set(e.name,a);let o=t.getResources(this.options);o.libs&&o.libs.forEach(e=>n.add(e));let s=new Map,c=2;o.bindings&&o.bindings.forEach(e=>{e.role===`output`?s.set(e.name,`(job_id * TOTAL_HEAP_PER_JOB + INSTRUCTIONS[op_ptr + 1u] * LIMB_COUNT)`):e.role===`input`&&(s.set(e.name,`(job_id * TOTAL_HEAP_PER_JOB + INSTRUCTIONS[op_ptr + ${c}u] * LIMB_COUNT)`),c++)}),o.uniforms&&o.uniforms.forEach(e=>{s.set(e.name,`INSTRUCTIONS[op_ptr + ${c}u]`),c++}),s.set(`scratch_atomic_ptr`,`(job_id * MAX_BINS * 64u)`),s.set(`scratch_heap_ptr`,`(job_id * TOTAL_HEAP_PER_JOB + TOTAL_HEAP_PER_JOB - (MAX_BINS * 64u))`),s.set(`scratch_ptr`,`(job_id * TOTAL_HEAP_PER_JOB + TOTAL_HEAP_PER_JOB - (MAX_BINS * 64u))`),o.workgroup_vars&&o.workgroup_vars.forEach(e=>{s.set(e.name,e.name)});let l=`fn exec_opcode_${a}(job_id: u32, thread_idx: u32, op_ptr: u32, workgroup_id: vec3<u32>, local_id: vec3<u32>, global_job_id: u32) {\n`;t.is_intra_op_parallel?l+=t.getExecutionWGSL(s,this.options):(l+=`
    if (thread_idx == 0u) {
`,l+=t.getExecutionWGSL(s,this.options),l+=`
    }
`),l+=`}

`,r+=l,i+=`            case ${a}u: { exec_opcode_${a}(job_id, thread_idx, op_ptr, workgroup_id, local_id, global_job_id); break; }\n`,a++}i+=`            default: { break; }
        }
        workgroupBarrier();
    }
`;let o=``;for(let e of n)if(this.runtime.wgsl_libs[e]){let t=this.runtime.wgsl_libs[e];o+=t+`
`}else console.warn(`Warning: Required WGSL library '${e}' not found in runtime.`);let s=`var<workgroup> wg_current_opcode: u32;
`,c=new Set([`wg_current_opcode`]);for(let e of t){let t=new e().getResources(this.options);if(t.workgroup_vars)for(let e of t.workgroup_vars)c.has(e.name)||(s+=`var<workgroup> ${e.name}: ${e.type};\n`,c.add(e.name))}return`
${s}

const LIMB_COUNT: u32 = ${this.options.limbCount}u;
const FP_BITS: u32 = ${this.options.fpBits}u;
struct MWN { limbs: array<u32, LIMB_COUNT> };
const DOUBLE_LIMB_COUNT: u32 = LIMB_COUNT * 2u;
struct DoubleMWN { limbs: array<u32, DOUBLE_LIMB_COUNT> };

// --- Universal PBA Type Injection ---
// 0=BASE2, 1=BASE_PHI, 2=CUSTOM, 3=FORMULA
const PBA_TYPE: u32 = ${this.options.pbaType===`ORDINAL_BASE2`?0:this.options.pbaType===`ORDINAL_BASE_PHI`?1:this.options.pbaType===`CUSTOM_TOPOLOGY`?2:3}u;
const FORMULA_OPCODE: u32 = ${this.options.formulaOpcode}u;
const MAX_BINS: u32 = ${this.options.maxBins}u;

${o}

@group(0) @binding(0) var<storage, read_write> HEAP: array<u32>;
@group(0) @binding(1) var<storage, read> INSTRUCTIONS: array<u32>;
@group(0) @binding(2) var<uniform> instruction_count: u32;
@group(0) @binding(3) var<uniform> TOTAL_HEAP_PER_JOB: u32;
@group(0) @binding(4) var<uniform> BATCH_SIZE: u32;
@group(0) @binding(5) var<storage, read> EXP2_LUT: array<array<u32, LIMB_COUNT>>;
@group(0) @binding(6) var<storage, read_write> SCRATCH_BUFFER: array<atomic<u32>>;

${r}

@compute @workgroup_size(256)
fn main(@builtin(local_invocation_id) local_id : vec3<u32>,
        @builtin(workgroup_id) workgroup_id : vec3<u32>) {
    // Prevent WebGPU from optimizing out bindings and causing bind group layout mismatch
    if (workgroup_id.x == 0xFFFFFFFFu && instruction_count == 0xFFFFFFFFu) {
        atomicStore(&SCRATCH_BUFFER[0], 0u);
        HEAP[0] = EXP2_LUT[0][0];
    }
${i}
}
`}_generateWGSL(e,t,n,r,i,a){let o=!1;for(let t of e)t.process.is_intra_op_parallel&&(o=!0);let s=``;for(let t of e){let e=new Map,n={...this.options,...t.params||{}},i=t.process.getResources(n);i.bindings&&i.bindings.forEach(n=>{let i=`${t.id}.${n.name}`;e.set(n.name,r.get(i))}),i.uniforms&&i.uniforms.forEach(n=>{let i=`${t.id}.${n.name}`;e.set(n.name,r.get(i))}),i.workgroup_vars&&i.workgroup_vars.forEach(t=>{e.set(t.name,r.get(t.name))}),s+=`\n// --- Process: ${t.process.name} ---\n{\n`,s+=t.process.getExecutionWGSL(e,this.options),s+=`
}`,o&&(s+=`
workgroupBarrier();
`)}let c=``;for(let e of i)if(this.runtime.wgsl_libs[e]){let t=this.runtime.wgsl_libs[e];e===`mwn_fp_exp2.wgsl`&&(t=`
@group(0) @binding(5) var<storage, read> EXP2_LUT: array<array<u32, LIMB_COUNT>>;

`+t),c+=t+`
`}else throw Error(`Required WGSL library '${e}' not found in runtime.`);binding_declarations+=`@group(0) @binding(0) var<storage, read_write> HEAP: array<u32>;
`,binding_declarations+=`@group(0) @binding(6) var<storage, read_write> SCRATCH_BUFFER: array<atomic<u32>>;
`,binding_counter=1;for(let[e,n]of t.entries())binding_declarations+=`@group(0) @binding(${binding_counter++}) var<uniform> ${e}: ${n.dataType};\n`,binding_counter===6&&binding_counter++;let l=``;for(let[e,t]of n.entries())l+=`var<workgroup> ${e}: ${t.type};\n`;let u=``;return u=o?`
    let thread_idx = local_id.x;
    let job_id = workgroup_id.x;
`:`
    let global_job_id = workgroup_id.x * 256u + local_id.x;
    if (global_job_id >= BATCH_SIZE) { return; }
    let job_id = global_job_id;
    let thread_idx = 0u; // Force to 0 to trigger sequential single-thread processes
`,{final_wgsl:`\n${l}\n\nconst BATCH_SIZE: u32 = ${a}u;\nconst LIMB_COUNT: u32 = ${this.options.limbCount}u;\nconst FP_BITS: u32 = ${this.options.fpBits}u;\nconst MAX_BINS: u32 = ${this.options.maxBins}u;\nstruct MWN { limbs: array<u32, LIMB_COUNT> };\nconst DOUBLE_LIMB_COUNT: u32 = LIMB_COUNT * 2u;\nstruct DoubleMWN { limbs: array<u32, DOUBLE_LIMB_COUNT> };\n\n${c}\n\n${binding_declarations}\n\n@compute @workgroup_size(256)\nfn main(@builtin(local_invocation_id) local_id : vec3<u32>,\n        @builtin(workgroup_id) workgroup_id : vec3<u32>) {\n    if (workgroup_id.x == 0xFFFFFFFFu && instruction_count == 0xFFFFFFFFu) {\n        atomicStore(&SCRATCH_BUFFER[0], 0u);\n        HEAP[0] = EXP2_LUT[0][0];\n    }\n${u}\n${s}\n}\n`,uses_intra_op:o,heap_gen_id:this.heap_gen_id}}},ee=class{constructor(e,t={}){this.runtime=e,this.device=e.device,this.compiler=new O(e,t),this.listeners=new Map,this.job_counter=0,this.graphCache=new Map,this.megakernelPipelines=new Map,this.jobCache=new Map}_hashGraph(e,t){let n=`BATCH:${t}|`,r=Array.isArray(e)?e:e.nodes||[];for(let e of r)n+=`${e.id}:${e.process}:${JSON.stringify(e.inputs)}:${JSON.stringify(e.params)}|`;return n}init(e){this.runtime||(this.runtime=e,this.device=e.device,this.compiler=new O(e))}on(e,t){this.listeners.has(e)||this.listeners.set(e,[]),this.listeners.get(e).push(t)}emit(e,...t){this.listeners.has(e)&&(this.listeners.get(e).forEach(e=>e(...t)),this.listeners.delete(e))}exec(e,t,n,r=1,i=!0){let a=`job_graph_${this.job_counter++}`;return this._execute_graph(a,e,t,n,r,i).catch(e=>{this.runtime.log(`[Engine Safety Net] Caught error from _execute_graph: ${e.message}`,`error`),this.emit(a,e,null)}),a}async _execute_graph(e,t,n,r,i,a){try{let{device:o}=this,s=this._hashGraph(t,i),c=e=>typeof e.process==`string`?e.process:e.process.constructor.name,l=[...new Set(t.nodes?t.nodes.map(c):t.map(c))].sort().join(`,`),u=this.megakernelPipelines.get(l);if(!u){let e=performance.now(),n=this.compiler.generateMegakernel(t),r=performance.now();this.last_wgsl=n,this.last_opcodeMap=Object.fromEntries(this.compiler.opcodeMap),u={promise:(async()=>{let t=o.createShaderModule({code:n}),i=await t.getCompilationInfo();if(i.messages.some(e=>e.type===`error`)){let e=`WGSL Compilation Error:
`,t=n.split(`
`);for(let n of i.messages)n.type===`error`&&(e+=`Line ${n.lineNum}: ${n.message}\n`,n.lineNum>0&&n.lineNum<=t.length&&(e+=`> ${t[n.lineNum-1]}\n`));throw this.runtime.log(`Failed WGSL dump to console...`,`error`),console.log(n),this.runtime.log(e,`error`),Error(e)}let a=performance.now();this.runtime.log(`[NumerakEngineV2] Starting createComputePipelineAsync...`);let s=await o.createComputePipelineAsync({layout:`auto`,compute:{module:t,entryPoint:`main`}});this.runtime.log(`[NumerakEngineV2] Finished createComputePipelineAsync!`);let c=performance.now();return this.runtime.log(`[Timer] generateMegakernel (JS string): ${(r-e).toFixed(2)} ms`),this.runtime.log(`[Timer] WebGPU createComputePipelineAsync: ${(c-a).toFixed(2)} ms`),s})(),opcodeMap:new Map(this.compiler.opcodeMap)},this.megakernelPipelines.set(l,u)}let d=await u.promise,f=this.graphCache.get(s);if(!f){let e=Array.isArray(t)?t:t.nodes;this.compiler.opcodeMap=u.opcodeMap;let n=this.compiler.compile(e,i,r),a=Math.ceil(this.compiler.options.maxBins*64/this.compiler.options.limbCount),c=o.createBuffer({size:(n.heap_gen_id+a)*this.compiler.options.limbCount*i*4,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST|GPUBufferUsage.COPY_SRC}),l=o.createBuffer({size:this.compiler.options.maxBins*64*i*4,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST|GPUBufferUsage.COPY_SRC}),p=n.instructions.byteLength,m=o.createBuffer({size:Math.max(p,65536),usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST});o.queue.writeBuffer(m,0,n.instructions);let h=[],g=0;h.push({binding:g++,resource:{buffer:c}}),h.push({binding:g++,resource:{buffer:m}});let _=new Uint32Array([n.instruction_count]),v=o.createBuffer({size:4,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});o.queue.writeBuffer(v,0,_),h.push({binding:g++,resource:{buffer:v}});let y=new Uint32Array([(n.heap_gen_id+a)*this.compiler.options.limbCount]),b=o.createBuffer({size:4,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});o.queue.writeBuffer(b,0,y),h.push({binding:g++,resource:{buffer:b}});let x=new Uint32Array([i]),S=o.createBuffer({size:4,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});o.queue.writeBuffer(S,0,x),h.push({binding:g++,resource:{buffer:S}});let C=n.exp2_lut_buffer,w=Math.max(C?C.byteLength:0,this.compiler.options.limbCount*4,128),T=o.createBuffer({size:w,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST});C.byteLength>0&&o.queue.writeBuffer(T,0,C),h.push({binding:5,resource:{buffer:T}}),h.push({binding:6,resource:{buffer:l}}),f={compiled:n,heapBuffer:c,scratchBuffer:l,bindGroup:o.createBindGroup({layout:d.getBindGroupLayout(0),entries:h}),instructionBuffer:m,countBuffer:v,megakernelPipeline:d},this.graphCache.set(s,f)}let{compiled:p,heapBuffer:m,scratchBuffer:h,bindGroup:g,instructionBuffer:_,countBuffer:v}=f;this.jobCache.set(e,f);let{heap_map:y}=p,b=p.final_output_var;if(r)if(y.has(r)){let e=y.get(r);b={external_id:r,heap_index:e.heap_index,size:e.size||1}}else{let e=(Array.isArray(t)?t:t.nodes||[]).find(e=>e.id===r);if(e){for(let[t,n]of y.entries())if(n.logical_names&&n.logical_names.some(t=>t.startsWith(e.id+`.`))){b={external_id:t,heap_index:n.heap_index,size:n.size||1};break}}}for(let[e,t]of y.entries()){let r=n[e];if(r){let e;e=ArrayBuffer.isView(r)?r:Array.isArray(r)?new Uint32Array(r):typeof r==`object`?new Uint32Array(Object.values(r)):r;let n=this.compiler.options.limbCount,a=p.heap_gen_id*n;if(i===1){let r=t.heap_index*n*4;o.queue.writeBuffer(m,r,e)}else{let r=e.length/i;for(let s=0;s<i;s++){let i=e.slice(s*r,(s+1)*r),c=(s*a+t.heap_index*n)*4;o.queue.writeBuffer(m,c,i)}}}}let x=o.createCommandEncoder(),S=x.beginComputePass();S.setPipeline(d),S.setBindGroup(0,g);let C=i;if(S.dispatchWorkgroups(C),S.end(),o.queue.submit([x.finish()]),await o.queue.onSubmittedWorkDone(),!a){this.emit(e,null,{status:`dispatched`});return}let w=m,T=[],E=await this.runtime.readback(w,Uint32Array),D=this.compiler.options.limbCount,O=p.heap_gen_id*D,ee=b.size||1;for(let e=0;e<i;e++){let n=e*O+b.heap_index*D,r=E.slice(n,n+ee*D);T.push({[b.external_id]:r,results:r,wgsl:this.compiler.generateMegakernel(t)})}T.fullHeap=E,T.heapMap=y,T.instructions=p.instructions,this.emit(e,null,T)}catch(t){this.runtime.log(`Graph execution failed: ${t.message}`,`error`),this.emit(e,t,null)}}async stream(e,t,n=1){try{let{device:r}=this,i=Array.isArray(t)?t:t.nodes,a=this.jobCache.get(e);if(!a)throw Error(`Job ${e} not found for streaming`);let o=this.compiler.compile(i,n,null,a.compiled.heap_map);r.queue.writeBuffer(a.instructionBuffer,0,o.instructions);let s=new Uint32Array([o.instruction_count]);r.queue.writeBuffer(a.countBuffer,0,s);let c=r.createCommandEncoder(),l=c.beginComputePass();return l.setPipeline(a.megakernelPipeline),l.setBindGroup(0,a.bindGroup),l.dispatchWorkgroups(n),l.end(),r.queue.submit([c.finish()]),await r.queue.onSubmittedWorkDone(),!0}catch(e){throw this.runtime.log(`Graph streaming failed: ${e.message}`,`error`),e}}async readback(e,t,n=1){let r=this.jobCache.get(e);if(!r)throw Error(`Job ${e} not found for readback`);let{compiled:i,heapBuffer:a}=r,o=await this.runtime.readback(a,Uint32Array),s=i.final_output_var;if(t&&i.heap_map.has(t)){let e=i.heap_map.get(t);s={external_id:t,heap_index:e.heap_index,size:e.size||1}}let c=[],l=this.compiler.options.limbCount,u=i.heap_gen_id*l,d=s&&s.size||1;for(let e=0;e<n;e++)if(s){let t=e*u+s.heap_index*l,n=o.slice(t,t+d*l);c.push({[s.external_id]:n,results:n})}else c.push({results:new Uint32Array});return c.fullHeap=o,c.heapMap=i.heap_map,c}},te=`modulepreload`,ne=function(e){return`/examples/tower-viz-app/`+e},re={},ie=function(e,t,n){let r=Promise.resolve();if(t&&t.length>0){let e=document.getElementsByTagName(`link`),i=document.querySelector(`meta[property=csp-nonce]`),a=i?.nonce||i?.getAttribute(`nonce`);function o(e){return Promise.all(e.map(e=>Promise.resolve(e).then(e=>({status:`fulfilled`,value:e}),e=>({status:`rejected`,reason:e}))))}function s(e){return import.meta.resolve?import.meta.resolve(e):new URL(e,new URL(`../../../src/node/plugins/importAnalysisBuild.ts`,import.meta.url)).href}r=o(t.map(t=>{if(t=ne(t,n),t=s(t),t in re)return;re[t]=!0;let r=t.endsWith(`.css`);for(let n=e.length-1;n>=0;n--){let i=e[n];if(i.href===t&&(!r||i.rel===`stylesheet`))return}let i=document.createElement(`link`);if(i.rel=r?`stylesheet`:te,r||(i.as=`script`),i.crossOrigin=``,i.href=t,a&&i.setAttribute(`nonce`,a),document.head.appendChild(i),r)return new Promise((e,n)=>{i.addEventListener(`load`,e),i.addEventListener(`error`,()=>n(Error(`Unable to preload CSS for ${t}`)))})}))}function i(e){let t=new Event(`vite:preloadError`,{cancelable:!0});if(t.payload=e,window.dispatchEvent(t),!t.defaultPrevented)throw e}return r.then(t=>{for(let e of t||[])e.status===`rejected`&&i(e.reason);return e().catch(i)})},ae=`csa.wgsl,mwn_add.wgsl,mwn_adic.wgsl,mwn_add_struct.wgsl,mwn_bitwise_and.wgsl,mwn_bitwise_not.wgsl,mwn_bitwise_or.wgsl,mwn_bitwise_xor.wgsl,mwn_clear_bit.wgsl,mwn_compare.wgsl,mwn_copy.wgsl,mwn_count_leading_zeros.wgsl,mwn_divide.wgsl,mwn_double_multiply.wgsl,mwn_exp.wgsl,mwn_fma_word.wgsl,mwn_fp_ceil.wgsl,mwn_fp_divide.wgsl,mwn_fp_dynamic_exp_scale.wgsl,mwn_fp_exp2.wgsl,mwn_fp_log2.wgsl,mwn_fp_floor.wgsl,mwn_fp_fract.wgsl,mwn_fp_multiply.wgsl,mwn_fp_normalize.wgsl,mwn_fp_round.wgsl,mwn_fp_to_int.wgsl,mwn_identity.wgsl,mwn_int_to_fp.wgsl,mwn_is_zero.wgsl,mwn_log2_fixed_point.wgsl,mwn_mod_add.wgsl,mwn_mod_exp.wgsl,mwn_mod_multiply.wgsl,mwn_mod_subtract.wgsl,mwn_mod.wgsl,mwn_msb.wgsl,mwn_multiply_word.wgsl,mwn_multiply.wgsl,mwn_matMul.wgsl,mwn_min.wgsl,mwn_max.wgsl,mwn_lsb_ptr.wgsl,mwn_msb_ptr.wgsl,mwn_nand.wgsl,mwn_nor.wgsl,mwn_normalize.wgsl,mwn_return_one.wgsl,mwn_return_self.wgsl,mwn_return_zero.wgsl,mwn_set_bit.wgsl,mwn_shift_left.wgsl,mwn_shift_right.wgsl,mwn_subtract.wgsl,mwn_test_bit.wgsl,mwn_xnor.wgsl,mwn_zero.wgsl,wgsl/pba_orchestrator.wgsl,wgsl/convolve.wgsl,wgsl/division.wgsl,wgsl/pba_subtract_parallel.wgsl`.split(`,`),oe={},k=!1;async function A(){if(k&&Object.keys(oe).length>0)return oe;if(!(typeof window<`u`&&window.document!==void 0)){let{readFile:e}=await ie(async()=>{let{readFile:e}=await import(`./emptyNodeShim-EidRIAfi.js`);return{readFile:e}},[]),{fileURLToPath:t}=await ie(async()=>{let{fileURLToPath:e}=await import(`./emptyNodeShim-EidRIAfi.js`);return{fileURLToPath:e}},[]),{dirname:n,resolve:r}=await ie(async()=>{let{dirname:e,resolve:t}=await import(`./emptyNodeShim-EidRIAfi.js`);return{dirname:e,resolve:t}},[]),i=n(t(import.meta.url)),a=r(i,`..`),o=ae.map(async t=>{try{let n=await e(t.startsWith(`wgsl/`)?r(a,t):r(i,`wgsl_libs`,t),`utf8`),o=t.includes(`/`)?t.split(`/`).pop():t;oe[o]=n}catch(e){console.error(`Failed to load WGSL library file in Node: ${t}`,e)}});return await Promise.all(o),k=!0,oe}let e=ae.map(async e=>{try{let t=(e.startsWith(`wgsl/`)?`./${e}`:`./engine/wgsl_libs/${e}`)+`?t=${Date.now()}`,n=await fetch(t);if(!n.ok)throw Error(`HTTP error! status: ${n.status}`);let r=await n.text(),i=e.includes(`/`)?e.split(`/`).pop():e;oe[i]=r}catch(t){console.error(`Failed to load WGSL library file: ${e}`,t)}});return await Promise.all(e),k=!0,console.log(`WGSL Standard Library loaded successfully.`),oe}var se=typeof window<`u`&&typeof document<`u`,ce=se?document.getElementById(`console`):null;function j(e,t=`log`){if(ce&&se){let n=document.createElement(`div`);n.className=`log-${t}`,n.textContent=`> ${e}`,ce.appendChild(n)}t===`error`?console.error(e):t===`warn`?console.warn(e):!se&&{}.NUMERAK_VERBOSE?console.log(e):se&&(console[t]?console[t](e):console.log(e))}var M={device:null,pipelines:{},wgsl_libs:{},engineCache:{},platform:se?`browser`:`node`,log:j,compare:function(e,t){if(e.length!==t.length)return!1;for(let n=0;n<e.length;n++)if(e[n]!==t[n])return!1;return!0}},le=null;async function N(e=M,t={}){if(e.device&&Object.keys(e.wgsl_libs||{}).length>0)return!0;if(e===M&&le)return le;let n=async()=>{j(`Initializing WebGPU...`,`info`);try{let n=t.platform||(se?`browser`:`node`);e.platform=n;let r=null;if(n===`browser`||typeof navigator<`u`&&navigator.gpu&&n!==`node`){if(typeof navigator>`u`||!navigator.gpu)throw Error(`WebGPU not supported on this browser.`);r=navigator.gpu}else{let e=await ie(()=>import(`./emptyNodeShim-EidRIAfi.js`),[]);e.globals&&Object.assign(globalThis,e.globals),r=e.create([])}e.gpuProvider=r;let i=await r.requestAdapter({powerPreference:`high-performance`});if(!i)throw Error(`No appropriate GPUAdapter found.`);e.adapter=i;let a={};return i.limits&&(i.limits.maxComputeWorkgroupStorageSize&&(a.maxComputeWorkgroupStorageSize=i.limits.maxComputeWorkgroupStorageSize),i.limits.maxStorageBuffersPerShaderStage&&(a.maxStorageBuffersPerShaderStage=i.limits.maxStorageBuffersPerShaderStage)),e.device=await i.requestDevice({requiredLimits:a}),typeof e.readback!=`function`&&(e.readback=M.readback.bind(e)),typeof e.log!=`function`&&(e.log=j),e.wgsl_libs=await A(),j(`WebGPU device initialized (${n}).`,`success`),!0}catch(e){return j(`Fatal Error Initializing WebGPU: ${e.message}`,`error`),le=null,!1}};return e===M?(le=n(),le):n()}async function ue(e=null,t={}){let n=e||M;if((!n.device||!n.wgsl_libs||Object.keys(n.wgsl_libs).length===0)&&!await N(n,t))throw Error(`Failed to initialize WebGPU runtime.`);return n}M.readback=async function(e,t=Uint32Array){let{device:n}=this||M;if(!n)throw Error(`Device not initialized for readback.`);let r=n.createCommandEncoder(),i=n.createBuffer({size:e.size,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});r.copyBufferToBuffer(e,0,i,0,e.size),n.queue.submit([r.finish()]),typeof n.queue.onSubmittedWorkDone==`function`&&await n.queue.onSubmittedWorkDone(),await i.mapAsync(GPUMapMode.READ);let a=i.getMappedRange().slice(0);return i.unmap(),i.destroy(),new t(a)};var de=class{constructor(){this.heapMap={}}set(e,t){t==null||Number.isNaN(t)?delete this.heapMap[e]:this.heapMap[e]=t}get(e){return this.heapMap[e]===void 0?null:this.heapMap[e]}getImplicitN(e){if(e===1)return this.heapMap[1]===void 0?null:this.heapMap[1];if(this.heapMap[e]!==void 0)return this.heapMap[e];if(e%2==1){let t=this.getImplicitN(e-1);if(t!==null)return t+1}return null}validate(){for(let e of Object.keys(this.heapMap)){let t=parseInt(e,10),n=this.heapMap[t];if(n<0)throw Error(`Parse Error at index ${t}: Negative values (${n}) are illegal inside the matrix. Golden functions must slope up/down at the Dorf level.`);if(t===1)continue;let r=Math.floor(t/2),i=this.getImplicitN(r);if(i===null)throw Error(`Parse Error at index ${t}: Parent node at index ${r} is undefined.`);if(t%2==0){if(n>=i-1)throw Error(`Parse Error at index ${t}: Invalid split. Cannot split ${i} at ${n}. Maximum split is ${i-2}.`)}else{let e=this.getImplicitN(t-1);if(e!==null&&n!==e+1)throw Error(`Parse Error at index ${t}: Right child must be exactly left child + 1 (${e+1}), but got ${n}.`)}}}getMaxDepth(){let e=0;for(let t of Object.keys(this.heapMap)){let n=parseInt(t,10);n>e&&(e=n)}return e===0?-1:Math.floor(Math.log2(e))}resolvePath(e){if(!e)return 1;let t=1;for(let n of e.toUpperCase())if(n===`L`)t*=2;else if(n===`R`)t=t*2+1;else throw Error(`Invalid path character: ${n}`);return t}getNode(e){return this.getImplicitN(this.resolvePath(e))}subduct(e){let t=this.resolvePath(e),n=this.getImplicitN(t);if(n===null)return!1;let r=t*2,i=t*2+1;if(this.getImplicitN(r)!==null||this.getImplicitN(i)!==null)throw Error(`Cannot subduct node at path '${e}' because it already has branches.`);return n<=2?!1:(this.set(r,n-2),this.set(i,n-1),!0)}superduct(e){let t=this.resolvePath(e),n=t*2,r=t*2+1;if(this.getImplicitN(n)===null&&this.getImplicitN(r)===null)return!1;let i=e=>{this.set(e,null);let t=e*2,n=e*2+1;this.getImplicitN(t)!==null&&i(t),this.getImplicitN(n)!==null&&i(n)};return i(n),i(r),!0}toMatrixString(e=!1){if(e){let e=[];for(let t of Object.keys(this.heapMap).sort((e,t)=>parseInt(e)-parseInt(t)))e.push(`${t}: ${this.heapMap[t]}`);return e.join(`
`)}let t=this.getMaxDepth();if(t===-1)return``;let n=[];for(let e=0;e<=t;e++){let t=2**e,r=t,i=[];for(let e=0;e<t;e++){let t=this.get(r+e);i.push(t===null?``:t.toString())}for(;i.length>0&&i[i.length-1]===``;)i.pop();n.push(i.join(`, `))}return n.join(`
`)}_fib(e){if(e<=0)return 0n;if(e<=2)return 1n;let t=1n,n=1n;for(let r=3;r<=e;r++){let e=t+n;t=n,n=e}return n}toSteps(){let e=[],t=(n,r,i)=>{let a=n*2,o=n*2+1,s=this.heapMap[a];if(s!=null){let e=s+1,n=i*this._fib(r-s-1),c=i*this._fib(r-s);t(a,s,n),t(o,e,c)}else e.push({value:r,repeats:i})},n=this.getImplicitN(1);return n!==null&&t(1,n,1n),e}interleave(e={}){return console.warn(`GoldenAST.interleave() is a placeholder morphism.`),this}},fe=class{static parseMatrix(e){let t=new de;if(!e)return t;let n=e.trim();if(n===``)return t;let r=n.split(`
`);if(n.includes(`:`))for(let e=0;e<r.length;e++){let n=r[e].trim();if(n===``)continue;let i=n.split(`,`);for(let e=0;e<i.length;e++){let n=i[e].trim();if(n===``)continue;let r=n.split(`:`);if(r.length===2){let e=parseInt(r[0].trim(),10),n=parseInt(r[1].trim(),10);!Number.isNaN(e)&&!Number.isNaN(n)&&t.set(e,n)}}}else{let e=0;for(let n=0;n<r.length;n++){let i=r[n].trim().split(`,`),a=2**e;for(let e=0;e<i.length;e++){let n=i[e].trim();if(n!==``){let r=parseInt(n,10);Number.isNaN(r)||t.set(a+e,r)}}e++}}return t.validate(),t}},P=class e{constructor(e=[],t=1){this.nomials=e,this.sign=t}getRoots(){return this.nomials.map(e=>e.getImplicitN(1)).filter(e=>e!==null)}static subZeckendorf(t,n){let r=t.map(e=>e===1?2:e).sort((e,t)=>t-e),i=n.map(e=>e===1?2:e).sort((e,t)=>t-e),a=!0;for(;a;){a=!1;for(let e=0;e<r.length;e++){let t=i.indexOf(r[e]);if(t!==-1){r.splice(e,1),i.splice(t,1),a=!0;break}}}for(;i.length>0;){i.sort((e,t)=>t-e),r.sort((e,t)=>e-t);let t=i[0],n=!1;for(let e=0;e<r.length;e++)if(r[e]>t){let t=r[e];r.splice(e,1),r.push(t-1==1?2:t-1),t-2>0&&r.push(t-2==1?2:t-2),n=!0;break}if(!n)return{sign:-1,roots:e.subZeckendorf(i,r).roots};r.sort((e,t)=>t-e);for(let e=0;e<r.length;e++){let t=i.indexOf(r[e]);if(t!==-1){r.splice(e,1),i.splice(t,1);break}}}return{sign:1,roots:e.reduceZeckendorf(r)}}sub(t){if(this.sign!==t.sign){let n=this.add(new e(t.nomials,this.sign));return n.sign=this.sign,n}let n=this.getRoots(),r=t.getRoots(),i=e.subZeckendorf(n,r);return new e(i.roots.map(e=>{let t=new de;return t.set(1,e),t}),this.sign*i.sign)}static reduceZeckendorf(e){let t=e.map(e=>e===1?2:e).sort((e,t)=>t-e),n=!0;for(;n;){n=!1,t.sort((e,t)=>t-e);for(let e=0;e<t.length;e++){if(e<t.length-1&&t[e]===t[e+1]){let r=t[e];t.splice(e,2),t.push(r+1),r-2>0&&t.push(r-2==1?2:r-2),n=!0;break}if(e<t.length-1&&t[e]===t[e+1]+1){let r=t[e];t.splice(e,2),t.push(r+1),n=!0;break}}}return t.sort((e,t)=>t-e)}div(t){if(t.getRoots().length===0)throw Error(`Division by zero`);if(this.sign<0||t.sign<0)throw Error(`Signed division not yet supported`);let n=new e(this.nomials,this.sign),r=[],i=t.getRoots(),a=Math.max(...i),o=a<=2?1:a;for(;n.getRoots().length>0;){let i=n.getRoots(),a=Math.max(...i),s=a<=2?1:a;if(s<o)break;let c=o===1?s:s-o+2;c<1&&(c=1);let l=!1;for(;c>=1;){let i=new de;i.set(1,c);let a=new e([i]).mul(t),o=n.sub(a);if(o.sign>0||o.getRoots().length===0){r.push(c),n=o,l=!0;break}else c--}if(!l)break}return r=e.reduceZeckendorf(r),{quotient:new e(r.map(e=>{let t=new de;return t.set(1,e),t})),remainder:n}}static factorIntegerToZeckendorf(e){let t=typeof e==`bigint`?e:BigInt(Math.floor(e));if(t<=0n)return[];let n=[0n,1n,1n];for(;n[n.length-1]<=t;)n.push(n[n.length-1]+n[n.length-2]);let r=[];for(;t>0n;){let e=-1;for(let r=n.length-1;r>=2;r--)if(n[r]<=t){e=r;break}if(e===-1)break;r.push(e),t-=n[e]}return r}static decodeZeckendorf(e){if(!e||e.length===0)return 0n;let t=Math.max(...e),n=[0n,1n,1n];for(;n.length<=t;)n.push(n[n.length-1]+n[n.length-2]);let r=0n;for(let t of e)t<n.length&&(r+=n[t]);return r}static fromBigInt(t){let n=BigInt(t),r=n<0n?-1:1,i=n<0n?-n:n;return new e(e.factorIntegerToZeckendorf(i).map(e=>{let t=new de;return t.set(1,e),t}),r)}getBigIntValue(){let e=this.getRoots();if(e.length===0)return 0n;let t=Math.max(...e),n=[0n,1n,1n];for(;n.length<=t;)n.push(n[n.length-1]+n[n.length-2]);let r=0n;for(let t of e)r+=n[t];return this.sign===1?r:-r}divLucas(t=7){let n=0;if(t===3)n=2;else if(t===7)n=4;else if(t===18)n=6;else throw Error(`Unsupported Lucas Base: `+t);let r=[],i=new e(this.nomials.map(e=>{let t=new de;return t.set(1,e.getImplicitN(1)),t}),this.sign);for(;;){let t=i.getRoots();if(t.length===0)break;let a=Math.max(...t);if(a<=n)break;let o=t.indexOf(a);t.splice(o,1),r.push(a-n),i=new e(t.map(e=>{let t=new de;return t.set(1,e),t}),i.sign);let s=a-2*n;if(s>0){let t=new de;t.set(1,s),i=i.sub(new e([t],i.sign))}else if(s!==0){let t=-s,n=t%2==0?-1:1,r=new de;r.set(1,t);let a=new e([r],i.sign*n);i=i.sub(a)}}return{quotient:new e(e.reduceZeckendorf(r).map(e=>{let t=new de;return t.set(1,e),t}),this.sign),remainder:i}}lucasMultiply(t,n=7){let r=0;if(n===3)r=2;else if(n===7)r=4;else if(n===18)r=6;else throw Error(`Unsupported Lucas Base`);let i=t,a=[];for(;i.getRoots().length>0;){let e=i.divLucas(n);if(a.push(e.remainder),i=e.quotient,i.getRoots().length===0)break}let o=new e([]),s=this;for(let t=0;t<a.length;t++){let n=a[t];if(n.getRoots().length>0){let e=s.mul(n);o=o.add(e)}if(t<a.length-1){let t=[],n=[];for(let e of s.getRoots()){t.push(e+r);let i=e-r;if(i>0)t.push(i);else if(i<0){let e=-i;(e%2==0?-1:1)==1?t.push(e):n.push(e)}}let i=new e(e.reduceZeckendorf(t).map(e=>{let t=new de;return t.set(1,e),t}),s.sign);if(n.length>0){let t=new e(e.reduceZeckendorf(n).map(e=>{let t=new de;return t.set(1,e),t}),s.sign);s=i.sub(t)}else s=i}}return o.sign=this.sign*t.sign,o}goldenMul(e,t=7){return this.lucasMultiply(e,t)}lucasMul(e,t=7){return this.lucasMultiply(e,t)}gMul(e,t=7){return this.lucasMultiply(e,t)}lucasButterfly(t){if(t===0)return this.mul(e.fromBigInt(2n));let n=[],r=[],i=t%2!=0;for(let e of this.getRoots()){n.push(e+t);let a=e-t;if(a>0)i?r.push(a):n.push(a);else if(a<0){let e=-a;((t+e+1)%2==0?1:-1)==1?n.push(e):r.push(e)}}let a=new e(e.reduceZeckendorf(n).map(e=>{let t=new de;return t.set(1,e),t}),this.sign);if(r.length>0){let t=new e(e.reduceZeckendorf(r).map(e=>{let t=new de;return t.set(1,e),t}),this.sign);return a.sub(t)}return a}lucasDivide(t){if(t.getRoots().length===0)throw Error(`Division by zero`);let n=new e(this.nomials,1),r=new e([]),i=t.getBigIntValue();i<0n&&(i=-i);let a=t.getRoots(),o=Math.max(...a),s=0,c=e.fromBigInt(1n);for(;s<512;){s++;let e=n.getRoots();if(e.length===0)break;let a=n.getBigIntValue();if(a<0n&&(a=-a),a<i)break;let l=Math.max(...e)-o+1;l<1&&(l=1);let u=!1;for(let e=l;e>=1;e--){let i=t.lucasButterfly(e),o=i.getBigIntValue();if(o<0n&&(o=-o),o<=a&&o>0n){n=n.sub(i);let t=c.lucasButterfly(e);r=r.add(t),u=!0;break}}if(!u)break}return r.sign=this.sign*t.sign,n.sign=this.sign,{quotient:r,remainder:n}}goldenDiv(e){return this.lucasDivide(e)}lucasDiv(e){return this.lucasDivide(e)}gDiv(e){return this.lucasDivide(e)}zmod(e){return this.div(e).remainder}add(t){if(this.sign!==t.sign)return this.sub(new e(t.nomials,this.sign));let n=this.getRoots(),r=t.getRoots(),i=[...n,...r];return new e(e.reduceZeckendorf(i).map(e=>{let t=new de;return t.set(1,e),t}),this.sign)}static mulIndices(t,n,r={}){let i=`${t},${n}`;if(r[i])return r[i];if(n<=0)return[];if(n===1||n===2)return[t];let a=[...e.mulIndices(t,n-1,r),...e.mulIndices(t,n-2,r)];return r[i]=e.reduceZeckendorf(a),r[i]}mul(t){let n=this.getRoots(),r=t.getRoots(),i=[];for(let t of n)for(let n of r){let r=Math.max(t,n),a=Math.min(t,n),o=e.mulIndices(r,a);i.push(...o)}return new e(e.reduceZeckendorf(i).map(e=>{let t=new de;return t.set(1,e),t}),this.sign*t.sign)}mulUnreduced(t){let n=this.toSequentialSteps(),r=t.toSequentialSteps(),i=[];for(let t of n)for(let n of r){let r=Math.max(t,n),a=Math.min(t,n),o=e.mulIndices(r,a);i.push(...o)}return new e(i.map(e=>{let t=new de;return t.set(1,e),t}),this.sign*t.sign)}static mergeSteps(e,t){let n=[],r=0,i=0,a=e.map(e=>({...e})),o=t.map(e=>({...e}));for(;r<a.length||i<o.length;){let e=r<a.length?a[r].value:0,t=i<o.length?o[i].value:0,s=r<a.length?a[r].repeats:0n,c=i<o.length?o[i].repeats:0n;if(s===0n&&r<a.length){r++;continue}if(c===0n&&i<o.length){i++;continue}if(r>=a.length)n.push({value:t,repeats:c}),i++;else if(i>=o.length)n.push({value:e,repeats:s}),r++;else{let l=s<c?s:c;n.push({value:e+t,repeats:l}),a[r].repeats-=l,o[i].repeats-=l}}let s=[];for(let e of n)s.length>0&&s[s.length-1].value===e.value?s[s.length-1].repeats+=e.repeats:s.push(e);return s}toSteps(){if(this.nomials.length===0)return[];let t=this.nomials[0].toSteps();for(let n=1;n<this.nomials.length;n++)t=e.mergeSteps(t,this.nomials[n].toSteps());return t}toSequentialSteps(){if(this.nomials.length===0)return[];let e=[];for(let t=0;t<this.nomials.length;t++){let n=this.nomials[t].toSteps();for(let t of n)for(let n=0n;n<t.repeats;n++)e.push(t.value)}return e}toMatrixStrings(){return this.nomials.map(e=>e.toMatrixString())}},F=(()=>{let e=new Int32Array(46);e[0]=0,e[1]=1;for(let t=2;t<46;t++)e[t]=e[t-1]+e[t-2]|0;return e})(),pe=class{constructor(e=1){this.state=e|0||1}nextU32(){this.state=this.state+2654435769|0;let e=this.state;return e=Math.imul(e^e>>>16,2246822507),e=Math.imul(e^e>>>13,3266489909),(e^e>>>16)>>>0}nextMod(e){return this.nextU32()%(e>>>0)}};function me(e,t=F[13]){let n=e/(t>0?t|0:1)|0;n>20&&(n=20),n<-19&&(n=-19);let r=F[20+n];return{numer:r,denom:F[20]+r|0,stepK:n}}function he(e,t,n){let{numer:r,denom:i}=me(e,t);return r<=0?0:r>=i?1:+(n.nextMod(i)<r>>>0)}var ge=class e{constructor(e=784,t=3136,{seed:n=1,resonantModes:r=F[6],zeroInit:i=!1,backend:a=`cpu`}={}){if(a!==`cpu`)throw Error(`GoldenBoltzmann backend '${a}' is not yet registered; use backend: 'cpu'.`);this.backend=a,this.inputSize=e|0,this.hiddenSize=t|0,this.resonantModes=r|0,this.rng=new pe(n),this.weights=new Int32Array(this.inputSize*this.hiddenSize),this.vbias=new Int32Array(this.inputSize),this.hbias=new Int32Array(this.hiddenSize),this.remainderW=null,this._connected=null,i||this._initGoldenCarrier()}_initGoldenCarrier(){let e=this.weights.length;for(let t=0;t<e;t++){let e=this.rng.nextMod(8);this.weights[t]=e===0?1:e===1?-1:0}this._connected=null}_getConnectedMask(){if(this._connected)return this._connected;let e=this.inputSize,t=this.hiddenSize,n=this.weights,r=new Uint8Array(t);for(let i=0;i<e;i++){let e=i*t;for(let i=0;i<t;i++)n[e+i]!==0&&(r[i]=1)}return this._connected=r,r}query(e,{topK:t=this.resonantModes,stochastic:n=!1,scaleDiv:r=F[13],allowNegativePeak:i=!1}={}){let a=this.inputSize,o=this.hiddenSize,s=this.weights,c=new Int32Array(this.hbias);for(let t=0;t<a;t++)if(e[t]>0){let e=t*o;for(let t=0;t<o;t++)c[t]=c[t]+s[e+t]|0}let l=new Uint8Array(o),u=[];if(n){let e=0;for(let t=0;t<o;t++){if(e){e=0;continue}he(c[t],r,this.rng)&&(l[t]=1,u.push(t),e=1)}return{result:l,prob:c,activeIndices:u}}let d=this._getConnectedMask(),f=-2147483648,p=!1;for(let e=0;e<o;e++)d[e]&&(p=!0,c[e]>f&&(f=c[e]));if(!p||!i&&f<=0)return{result:l,prob:c,activeIndices:u};let m=f>0?f*F[11]/F[12]|0:-2147483648,h=[];for(let e=0;e<o;e++)d[e]&&c[e]>=m&&h.push(e);h.sort((e,t)=>c[t]-c[e]);let g=new Uint8Array(o),_=0;for(let e=0;e<h.length&&_<t;e++){let t=h[e];g[t]||(l[t]=1,u.push(t),g[t]=1,t>0&&(g[t-1]=1),t+1<o&&(g[t+1]=1),_++)}return u.sort((e,t)=>e-t),{result:l,prob:c,activeIndices:u}}activate(e,{stochastic:t=!1,scaleDiv:n=F[11],modeGains:r=null}={}){let i=this.inputSize,a=this.hiddenSize,o=this.weights,s=new Int32Array(this.vbias),c=[];for(let t=0;t<a;t++)e[t]>0&&c.push(t);let l=c.length;if(r)for(let e=0;e<i;e++){let t=e*a,n=s[e];for(let e=0;e<l;e++){let i=c[e];n=n+Math.imul(o[t+i],r[i])|0}s[e]=n}else for(let e=0;e<i;e++){let t=e*a,n=s[e];for(let e=0;e<l;e++)n=n+o[t+c[e]]|0;s[e]=n}let u=new Uint8Array(i);if(t)for(let e=0;e<i;e++)u[e]=he(s[e],n,this.rng);else for(let e=0;e<i;e++)u[e]=+(s[e]>0);return{result:u,prob:s}}settle(e,t=1,n={}){let r=e,i=null,a=null;for(let e=0;e<t;e++){let t=this.query(r,{...n,allowNegativePeak:e===0?!0:!!n.allowNegativePeak}),o=this.activate(t.result);r=o.result,i=t,a=o.prob}return{result:r,prob:a,hidden:i.result,activeIndices:i.activeIndices}}trainOneShot(e,{quantumPos:t=F[18],inhibQuantum:n=F[8],modesPerSample:r=F[6]}={}){let i=e.length;if(i===0)return{imprintedColumns:0};let a=this.inputSize,o=this.hiddenSize,s=this.weights,c=new Uint8Array(o),l=new Int32Array(o).fill(-1),u=new Int32Array(o),d=new Int32Array(a*o);for(let f=0;f<i;f++){let i=e[f],p=0;for(let e=0;e<a;e++)i[e]>0&&p++;if(p===0)continue;let m=new Int32Array(o);for(let e=0;e<a;e++)if(i[e]>0){let t=e*o;for(let e=0;e<o;e++)m[e]=m[e]+s[t+e]|0}let h=Array.from({length:o},(e,t)=>t).sort((e,t)=>m[t]-m[e]),g=new Uint8Array(o),_=[];for(let e=0;e<o&&_.length<r;e++){let t=h[e];!c[t]&&!g[t]&&(_.push(t),c[t]=1,g[t]=1,t>0&&(g[t-1]=1),t+1<o&&(g[t+1]=1))}if(_.length<r)for(let e=0;e<o&&_.length<r;e++){let t=h[e];g[t]||(_.push(t),g[t]=1,t>0&&(g[t-1]=1),t+1<o&&(g[t+1]=1))}let v=t/p|0,y=n|0;for(let e=0;e<_.length;e++){let t=_[e];l[t]=f,u[t]++;for(let e=0;e<a;e++)d[e*o+t]+=i[e]>0?v:-y}}let f=0;for(let e=0;e<o;e++)u[e]>0&&f++;for(let e=0;e<a*o;e++){let t=u[e%o];s[e]=t>0?d[e]/t|0:0}return this._connected=null,{imprintedColumns:f}}trainJointOneShot(e,t,{primarySize:n=this.inputSize-t.length,quantumPos:r=F[18],inhibQuantum:i=F[8],tagQuantum:a=F[10],modesPerSample:o=1}={}){let s=e.length,c=t.length,l=this.inputSize;if(n+c!==l)throw Error(`trainJointOneShot length mismatch: primarySize (${n}) + signature (${c}) !== inputSize (${l})`);if(s===0)return{imprintedColumns:0};let u=this.hiddenSize,d=this.weights,f=new Uint8Array(u),p=new Int32Array(u),m=new Int32Array(l*u);for(let l=0;l<s;l++){let s=e[l],h=0;for(let e=0;e<n;e++)s[e]>0&&h++;if(h===0)continue;let g=new Int32Array(u);for(let e=0;e<n;e++)if(s[e]>0){let t=e*u;for(let e=0;e<u;e++)g[e]=g[e]+d[t+e]|0}let _=Array.from({length:u},(e,t)=>t).sort((e,t)=>g[t]-g[e]),v=new Uint8Array(u),y=[];for(let e=0;e<u&&y.length<o;e++){let t=_[e];!f[t]&&!v[t]&&(y.push(t),f[t]=1,v[t]=1,t>0&&(v[t-1]=1),t+1<u&&(v[t+1]=1))}if(y.length<o)for(let e=0;e<u&&y.length<o;e++){let t=_[e];v[t]||(y.push(t),v[t]=1,t>0&&(v[t-1]=1),t+1<u&&(v[t+1]=1))}let b=r/h|0,x=i|0,S=a|0;for(let e=0;e<y.length;e++){let r=y[e];p[r]++;for(let e=0;e<n;e++)m[e*u+r]+=s[e]>0?b:-x;for(let e=0;e<c;e++)m[(n+e)*u+r]+=t[e]>0?S:-S}}let h=0;for(let e=0;e<u;e++)p[e]>0&&h++;for(let e=0;e<l*u;e++){let t=p[e%u];d[e]=t>0?m[e]/t|0:0}return this._connected=null,{imprintedColumns:h}}trainMultiReceptiveOneShot(e,t,n,{primarySize:r=784,quantumPos:i=F[18],inhibQuantum:a=F[8],tagQuantum:o=F[10]}={}){let s=n.length,c=t.length,l=r+s*c;if(this.inputSize!==l)throw Error(`trainMultiReceptiveOneShot expected inputSize=${l}, got ${this.inputSize}`);if(this.hiddenSize%s!==0)throw Error(`hiddenSize (${this.hiddenSize}) must be divisible by numWindows (${s})`);let u=this.hiddenSize,d=u/s|0,f=this.weights;f.fill(0);let p=0;for(let l=0;l<s;l++){let s=n[l],m=l*d;for(let e=0;e<s.length;e++){let t=s[e]*u;for(let e=m;e<m+d;e++){let n=this.rng.nextMod(8);f[t+e]=n===0?1:n===1?-1:0}}let h=new Uint8Array(d),g=new Int32Array(d),_=new Int32Array(s.length*d),v=new Int32Array(c*d),y=Math.max(F[7],a*r/s.length|0),b=o|0;for(let n=0;n<e.length;n++){let r=e[n],a=0;for(let e=0;e<s.length;e++)r[s[e]]>0&&a++;if(a<5)continue;let o=new Int32Array(d);for(let e=0;e<s.length;e++)if(r[s[e]]>0){let t=s[e]*u+m;for(let e=0;e<d;e++)o[e]=o[e]+f[t+e]|0}let l=Array.from({length:d},(e,t)=>t).sort((e,t)=>o[t]-o[e]),p=-1;for(let e=0;e<d;e++)if(!h[l[e]]){p=l[e],h[p]=1;break}p<0&&(p=l[0]),g[p]++;let x=i/a|0;for(let e=0;e<s.length;e++)_[e*d+p]+=r[s[e]]>0?x:-y;for(let e=0;e<c;e++)v[e*d+p]+=t[e]>0?b:-b}for(let e=0;e<d;e++)g[e]>0&&p++;for(let e=0;e<s.length;e++){let t=s[e]*u+m;for(let n=0;n<d;n++){let r=g[n];f[t+n]=r>0?_[e*d+n]/r|0:0}}let x=r+l*c;for(let e=0;e<c;e++){let t=(x+e)*u+m;for(let n=0;n<d;n++){let r=g[n];f[t+n]=r>0?v[e*d+n]/r|0:0}}}return this._connected=null,{imprintedColumns:p}}trainCD(e,{stepGain:t=F[6],topK:n=this.resonantModes}={}){let r=e.length;if(r===0)return{hammingError:0,meanAbsStep:0};let i=this.inputSize,a=this.hiddenSize,o=this.weights;this.remainderW||=new Int32Array(i*a);let s=this.remainderW,c=new Int32Array(i*a),l=new Int32Array(i*a),u=0;for(let t=0;t<r;t++){let r=e[t],o=this.query(r,{topK:n,allowNegativePeak:!0}).result,s=this.activate(o).result,d=this.query(s,{topK:n,allowNegativePeak:!0}).result;for(let e=0;e<i;e++){+(r[e]>0)!==s[e]&&u++;let t=e*a;if(r[e]>0)for(let e=0;e<a;e++)o[e]&&c[t+e]++;if(s[e]>0)for(let e=0;e<a;e++)d[e]&&l[t+e]++}}let d=0;for(let e=0;e<i*a;e++){let n=Math.imul(c[e]-l[e],t)+s[e],i=n/r|0;s[e]=n-Math.imul(i,r),o[e]=o[e]+i|0,d+=i<0?-i:i}return this._connected=null,{hammingError:u,meanAbsStep:d/(i*a)|0}}resonanceScore(e,t=this.resonantModes){let{activeIndices:n,prob:r}=this.query(e,{topK:t,allowNegativePeak:!0}),i=0;for(let e=0;e<n.length;e++)i=i+r[n[e]]|0;return i}static hiddenToGoldenDorf(e){let t=[];for(let n=e.length-1;n>=0;n--)e[n]>0&&t.push(n+2);return new P(P.reduceZeckendorf(t).map(e=>{let t=new de;return t.set(1,e),t}),1)}static goldenDorfToHidden(e,t=3136){let n=new Uint8Array(t),r=e.getRoots();for(let e=0;e<r.length;e++){let i=r[e]-2;i>=0&&i<t&&(n[i]=1)}return n}static hiddenToBigInt(e){let t=-1;for(let n=e.length-1;n>=0;n--)if(e[n]>0){t=n;break}if(t<0)return 0n;let n=1n,r=1n,i=e[0]>0?1n:0n;for(let a=1;a<=t;a++){let t=n+r;n=r,r=t,e[a]>0&&(i+=r)}return i}static superpose(t,n=null){if(!t||t.length===0)throw Error(`GoldenBoltzmann.superpose requires at least one brain.`);let r=t[0].inputSize,i=t[0].hiddenSize,a=new e(r,i,{seed:9999,resonantModes:t[0].resonantModes,zeroInit:!0}),o=a.weights,s=a.vbias,c=a.hbias;for(let e=0;e<t.length;e++){let a=t[e];if(a.inputSize!==r||a.hiddenSize!==i)throw Error(`Shape mismatch at track ${e}: expected [${r}, ${i}], got [${a.inputSize}, ${a.hiddenSize}]`);let l=n?n[e]|0:1;if(l===0)continue;let u=a.weights;for(let e=0;e<o.length;e++)o[e]=o[e]+Math.imul(u[e],l)|0;for(let e=0;e<r;e++)s[e]=s[e]+Math.imul(a.vbias[e],l)|0;for(let e=0;e<i;e++)c[e]=c[e]+Math.imul(a.hbias[e],l)|0}return a}static superposeDeconflicted(t,{trackGains:n=null,receptiveFields:r=null,numBanks:i=r?r.length:1,primarySize:a=t?.[0]?.inputSize>784?784:t?.[0]?.inputSize??784,quantumPos:o=F[18],inhibQuantum:s=F[8],useOddSlots:c=!0,conserveQuantum:l=!0}={}){if(!t||t.length===0)throw Error(`GoldenBoltzmann.superposeDeconflicted requires at least one brain.`);let u=t[0].inputSize,d=t[0].hiddenSize;if(d%i!==0)throw Error(`hiddenSize (${d}) must be divisible by numBanks (${i})`);let f=(e,t)=>t===0?e:f(t,e%t),p=e=>{if(e<=1)return 1;for(let t=F[11];t>=1;t--){let n=t%e;if(n>0&&f(n,e)===1)return n}return 1},m=new e(u,d,{seed:9999,resonantModes:t[0].resonantModes,zeroInit:!0}),h=m.weights,g=d/i|0,_=r?null:Int32Array.from({length:a},(e,t)=>t);for(let e=0;e<i;e++){let i=r?r[e]:_,f=e*g,m=g/2|0,v=c?g:m,y=new Int32Array(u*g),b=new Int32Array(g),x=new Int16Array(g).fill(-1),S=t.map((e,t)=>{if(e.inputSize!==u||e.hiddenSize!==d)throw Error(`Shape mismatch at track ${t}: expected [${u}, ${d}], got [${e.inputSize}, ${e.hiddenSize}]`);let r=n?n[t]|0:1;if(r<=0)return[];let i=e._getConnectedMask(),a=[];for(let e=0;e<g;e++)i[f+e]&&a.push({c:t,srcCol:f+e,gain:r});return a}),C=[],w=0;for(let e=0;e<S.length;e++)S[e].length>w&&(w=S[e].length);for(let e=0;e<w;e++)for(let t=0;t<S.length;t++)e<S[t].length&&C.push(S[t][e]);let T=p(Math.max(1,m)),E=0,D=new Int32Array(u);for(let e=0;e<C.length;e++){let{c:n,srcCol:r,gain:o}=C[e],s=t[n].weights;for(let e=0;e<u;e++)D[e]=Math.imul(s[e*d+r],o);if(E<m){let e=((r-f>>1)+n*T)%m;for(;b[e<<1]>0;)e=(e+T)%m;let t=e<<1;b[t]=1,x[t]=n,E++;for(let e=0;e<u;e++)y[e*g+t]=D[e]}else if(c&&E<v){let e=((r-f>>1)+(n+5)*T)%m,t=-1,i=-1;for(let r=0;r<m;r++){let r=(e<<1)+1;if(r<g&&b[r]===0){i<0&&(i=r);let e=x[r-1],a=r+1<g?x[r+1]:-1;if(e!==n&&a!==n){t=r;break}}e=(e+T)%m}let a=t>=0?t:i;b[a]=1,x[a]=n,E++;for(let e=0;e<u;e++)y[e*g+a]=D[e]}else{let e=0,t=-2147483648;for(let n=0;n<g;n++){let r=b[n];if(r===0)continue;let o=0;for(let e=a;e<u;e++){let t=y[e*g+n]/r|0;o=o+Math.imul(D[e],t)|0}for(let e=0;e<i.length;e++){let t=i[e],a=y[t*g+n]/r|0;o=o+Math.imul(D[t],a)|0}o>t&&(t=o,e=n)}b[e]++;for(let t=0;t<u;t++)y[t*g+e]+=D[t]}}let O=Math.max(F[7],s*a/Math.max(1,i.length)|0);for(let e=0;e<g;e++){let t=b[e];if(t===0)continue;let n=f+e;if(!l||t===1)for(let r=0;r<u;r++)h[r*d+n]=y[r*g+e]/t|0;else{let r=0;for(let n=0;n<i.length;n++){let a=y[i[n]*g+e]/t|0;a>0&&(r+=a)}let s=o;for(let a=0;a<i.length;a++){let o=i[a],c=y[o*g+e]/t|0;c>0&&r>0?h[o*d+n]=Math.max(1,c*s/r|0):h[o*d+n]=c<0?Math.max(-O,c):-(O>>1||1)}for(let r=a;r<u;r++)h[r*d+n]=y[r*g+e]/t|0}}}return m._connected=null,m}static classify(e,t){let n=new Int32Array(e.length),r=0,i=-2147483648;for(let a=0;a<e.length;a++){let o=e[a].resonanceScore(t);n[a]=o,o>i&&(i=o,r=a)}return{predictedClass:r,scores:n}}},_e=new Int32Array([0,F[14],F[15],800,F[16],1220,F[17],2e3,F[18]]),ve=new Int32Array([0,F[2],F[4],F[6],F[8],F[10],F[12],F[14],F[16]]);function ye(e,t=_e,n=ve){let r=e|0;if(r<=t[0])return n[0]|0;let i=t.length-1;if(r>=t[i])return n[i]|0;for(let e=0;e<i;e++){let i=t[e],a=t[e+1];if(r>=i&&r<=a){let t=a-i|0;if(t<=0)return n[e]|0;let o=n[e],s=n[e+1]-o|0;return o+(Math.imul(r-i,s)/t|0)|0}}return 0}function be(e,t=[F[9],F[7],F[5],F[3]]){let n=e.length,r=new Int32Array(n),i=Array.from({length:n},(e,t)=>t).sort((t,n)=>e[n]-e[t]),a=Math.min(n,t.length);for(let n=0;n<a;n++){let a=i[n];e[a]>0&&(r[a]=t[n]|0)}return r}var xe=class{constructor(e=_e,t=ve){this.knotsX=new Int32Array(e),this.knotsY=new Int32Array(t),this.remainderY=new Int32Array(this.knotsY.length)}eval(e){return ye(e,this.knotsX,this.knotsY)}updateLocal(e,t,n=16){let r=e|0,i=this.knotsX.length-1;if(r<=this.knotsX[0])return;let a=r>=this.knotsX[i]?i-1:this._findBracket(r),o=this.knotsX[a],s=this.knotsX[a+1],c=Math.max(1,s-o|0),l=Math.min(s,Math.max(o,r))-o,u=c-l;this._applyKnotDelta(a,Math.imul(t|0,u),Math.imul(c,n)),this._applyKnotDelta(a+1,Math.imul(t|0,l),Math.imul(c,n))}_findBracket(e){for(let t=0;t<this.knotsX.length-1;t++)if(e>=this.knotsX[t]&&e<=this.knotsX[t+1])return t;return this.knotsX.length-2}_applyKnotDelta(e,t,n){if(e===0)return;let r=t+this.remainderY[e]|0,i=r/n|0;this.remainderY[e]=r-Math.imul(i,n)|0,this.knotsY[e]=Math.max(1,this.knotsY[e]+i|0)}},Se=[ve,new Int32Array([0,1,2,5,13,34,89,233,610]),new Int32Array([0,0,1,3,8,21,55,144,377])];function Ce(e,t,{numWindows:n=4,numPasses:r=3,modesPerPass:i=3}={}){let a=t.length,o=e.hiddenSize,s=o/n|0,c=e.weights,l=e._getConnectedMask(),u=new Int32Array(e.hbias);for(let e=0;e<a;e++)if(t[e]>0){let t=e*o;for(let e=0;e<o;e++)u[e]=u[e]+c[t+e]|0}let d=new Uint8Array(o),f=new Uint8Array(o),p=new Int32Array(o),m=new Int32Array(r);for(let e=0;e<r;e++){let t=Se[Math.min(e,Se.length-1)];for(let r=0;r<n;r++){let n=r*s,a=-2147483648;for(let e=n;e<n+s;e++)l[e]&&!d[e]&&u[e]>a&&(a=u[e]);if(a<=-2e9)continue;let o=a>0?a*F[10]/F[12]|0:-2147483648,c=[];for(let e=n;e<n+s;e++)l[e]&&!d[e]&&u[e]>=o&&c.push(e);c.sort((e,t)=>u[t]-u[e]);let h=0;for(let r=0;r<c.length&&h<i;r++){let i=c[r];d[i]||(f[i]=1,p[i]=Math.max(1,ye(u[i],_e,t)),d[i]=1,i>n&&(d[i-1]=1),i+1<n+s&&(d[i+1]=1),h++,m[e]++)}}}return{stackedH:f,stackedGains:p,passActiveCounts:m}}function we(e){return Number.isInteger(e)&&e>=2&&(e&e-1)==0}function Te(e){let t=e.length;if(!we(t))throw Error(`fwhtInt32 requires a power-of-two vector length, got ${t}`);for(let n=1;n<t;n<<=1){let r=n<<1;for(let i=0;i<t;i+=r)for(let t=0;t<n;t++){let r=e[i+t],a=e[i+n+t];e[i+t]=r+a|0,e[i+n+t]=r-a|0}}return e}function Ee(e,t=2){let n=e.length;if(!we(n))throw Error(`fwhtFibonacciInt32 requires a power-of-two vector length, got ${n}`);let r=Math.max(1,t|0);if(r===1)return Te(e);let i=F[r+1],a=F[r];for(let t=1;t<n;t<<=1){let r=t<<1;for(let o=0;o<n;o+=r)for(let n=0;n<t;n++){let r=e[o+n],s=e[o+t+n];e[o+n]=Math.imul(i,r)+Math.imul(a,s)|0,e[o+t+n]=Math.imul(a,r)-Math.imul(i,s)|0}}return e}function De(e,t=16,n=2){if(!we(t))throw Error(`Length must be a power of two, got ${t}`);let r=e|0;if(r<1||r>=t)throw Error(`slotIndex (${r}) must satisfy 1 <= slotIndex < ${t}`);let i=new Int32Array(t);return i[r]=1,Ee(i,n)}function Oe(e,t=128){if(!we(t))throw Error(`Hadamard length must be a power of two, got ${t}`);let n=e|0;if(n<1||n>=t)throw Error(`slotIndex (${n}) must satisfy 1 <= slotIndex < ${t} to stay DC-balanced`);let r=new Int32Array(t);r[n]=1,Te(r);let i=new Uint8Array(t);for(let e=0;e<t;e++)i[e]=+(r[e]>0);return i}function ke(e,{numClasses:t=10,classIds:n=null,ternary:r=!1,unclipped:i=!1}={}){let a=e.length,o=new Int32Array(a);if(i)for(let t=0;t<a;t++)o[t]=e[t]|0;else if(r)for(let t=0;t<a;t++){let n=e[t];o[t]=n>0?1:n<0?-1:0}else for(let t=0;t<a;t++)o[t]=e[t]>0?1:-1;Te(o);let s=n||Array.from({length:t},(e,t)=>t),c=new Int32Array(t);for(let e=0;e<t;e++)e+1<a&&(c[e]=o[e+1]);let l=s[0],u=-2147483648,d=s.length>1?s[1]:s[0],f=-2147483648;for(let e=0;e<s.length;e++){let t=s[e],n=o[t+1];n>u?(f=u,d=l,u=n,l=t):n>f&&(f=n,d=t)}return{predictedClass:l,bestSlot:l+1,peakScore:u,runnerUpClass:d,runnerUpScore:f,margin:u-f|0,classScores:c,spectrum:o}}function Ae(e=28){function t(t,n,r,i){let a=[];for(let o=t;o<=n;o++)for(let t=r;t<=i;t++)a.push(o*e+t);return new Int32Array(a)}function n(t,n){let r=[];for(let i=0;i<e;i++)if(!(i>=t&&i<=n))for(let t=0;t<e;t++)r.push(i*e+t);return new Int32Array(r)}let r=(e*3>>2)-1,i=e>>2;return[t(0,e-1,0,e-1),t(0,r,0,e-1),t(i,e-1,0,e-1),n(10,16)]}var je=new Uint16Array([3525,2955,1815,3629,3163,2231,367,733,1465,2929,1763,4094]);function Me(e){let t=e>>>0;return t-=t>>>1&1431655765,t=(t&858993459)+(t>>>2&858993459),(t+(t>>>4)&252645135)*16843009>>>24}function Ne(e){let t=e&4095,n=0;for(let e=0;e<12;e++){let r=Me(t&je[e])&1;n|=r<<e}return t<<12|n}function Pe(e){let t=e>>>12&4095,n=e&4095,r=0;for(let e=0;e<12;e++)Me(t&je[e])&1^n>>>e&1&&(r|=1<<e);return r}var Fe=(()=>{let e=new Int32Array(4096).fill(-1);e[0]=0;for(let t=0;t<24;t++){let n=1<<t;e[Pe(n)]=n;for(let r=t+1;r<24;r++){let t=n|1<<r;e[Pe(t)]=t;for(let n=r+1;n<24;n++){let r=t|1<<n;e[Pe(r)]=r}}}return e})();function Ie(e){let t=new Uint8Array(24);for(let n=0;n<24;n++)t[n]=e>>>23-n&1;return t}function Le(e){let t=0;for(let n=0;n<24;n++)e[n]>0&&(t|=1<<23-n);return t}function Re(e=16){let t=[];for(let e=1;e<4096;e++)Me(Ne(e))===12&&t.push(e);let n=[t[0]],r=[Ne(t[0])],i=Math.min(e,64);for(let e=1;e<i;e++){let i=t[e],a=-1;for(let e=0;e<t.length;e++){let n=t[e],o=Ne(n),s=24;for(let e=0;e<r.length;e++){let t=Me(o^r[e]);t<s&&(s=t)}s>a&&(a=s,i=n)}n.push(i),r.push(Ne(i))}if(e>i){let i=new Set(n);for(let a of t){if(n.length>=e)break;i.has(a)||(i.add(a),n.push(a),r.push(Ne(a)))}}let a=new Map,o=Array(e);for(let t=0;t<e;t++)a.set(n[t],t),o[t]=Ie(r[t]);let s=24;for(let t=0;t<e;t++)for(let n=t+1;n<e;n++){let e=Me(r[t]^r[n]);e<s&&(s=e)}return{numClasses:e,totalDodecads:t.length,minPairwiseDistance:s,classMessages:n,classWords:r,classCodeBits:o,encodeClass(e){return o[e]},decodeBits(e){let t=Le(e),n=Pe(t),r=Fe[n];if(r<0)return{ok:!1,status:`UNCORRECTABLE`,syndrome:n,errorsCorrected:-1,correctedWord:t,correctedBits:new Uint8Array(e),msg12:-1,classId:-1};let i=t^r,o=Me(r),s=i>>>12&4095,c=a.has(s)?a.get(s):-1;return{ok:c>=0,status:c<0?`UNREGISTERED`:o===0?`EXACT`:`CORRECTED`,syndrome:n,errorsCorrected:o,errorMask:r,correctedWord:i,correctedBits:Ie(i),msg12:s,classId:c}}}}var ze=new Int32Array([1024,1019,1004,980,946,903,851,792,724,650,569,483,392,297,200,100,0,-100,-200,-297,-392,-483,-569,-650,-724,-792,-851,-903]),Be=new Int32Array([0,100,200,297,392,483,569,650,724,792,851,903,946,980,1004,1019,1024,1019,1004,980,946,903,851,792,724,650,569,483]);function Ve(e){if(e<=0)return 0;let t=e|0,n=t+1>>1;for(;n<t;)t=n,n=t+(e/t|0)>>1;return t}function He(e,{activation:t=`golden_softmax`,tau:n=40960,passes:r=2,dim:i=28}={}){let a=i*i,o=[];for(let t=0;t<a;t++)e[t]>0&&o.push(t);let s=o.length,c=new Int32Array(a),l=new Int32Array(a),u=new Int32Array(a),d=new Int32Array(a),f=new Uint8Array(a*4);if(s<=1)return{activeTokens:s,dxMap:c,dyMap:l,magMap:u,biharmonicMap:d,featureBits:f};let p=new Int32Array(s*4);for(let e=0;e<s;e++){let t=o[e],n=t%i,r=t/i|0;p[e*4+0]=ze[n],p[e*4+1]=Be[n],p[e*4+2]=ze[r],p[e*4+3]=Be[r]}let m=new Int32Array(s*s);for(let e=0;e<s;e++){let t=p[e*4+0],n=p[e*4+1],r=p[e*4+2],i=p[e*4+3];for(let a=e;a<s;a++){let o=Math.imul(t,p[a*4+0])+Math.imul(n,p[a*4+1])+Math.imul(r,p[a*4+2])+Math.imul(i,p[a*4+3])|0;m[e*s+a]=o,m[a*s+e]=o}}function h(e,n){let r=new Int32Array(s*4);for(let i=0;i<s;i++){let a=i*s,o=m[a+i],c=0,l=0,u=0,d=0,f=0;for(let r=0;r<s;r++){let i=Math.max(0,o-m[a+r]|0),s=0;if(t===`golden_softmax`){let e=i/n|0;s=e<=14?F[16-e]:0}else if(t===`golden_sigmoid`){let e=Math.imul(n,2)-i|0;if(e>-Math.imul(n,4)){let{numer:t,denom:r}=me(e,n);s=t*1024/r|0}}else if(t===`relu_cone`){let e=Math.imul(n,3);s=i<e?e-i>>6:0}else if(t===`kan_mexican_hat`){let e=Math.imul(n,4);i<e&&(s=ye(Math.imul(e-i,F[18])/e|0))}else throw Error(`Unknown self-attention activation: ${t}`);s>0&&(c=c+s|0,l=l+Math.imul(s,e[r*4+0])|0,u=u+Math.imul(s,e[r*4+1])|0,d=d+Math.imul(s,e[r*4+2])|0,f=f+Math.imul(s,e[r*4+3])|0)}if(c>0)r[i*4+0]=l/c|0,r[i*4+1]=u/c|0,r[i*4+2]=d/c|0,r[i*4+3]=f/c|0;else for(let t=0;t<4;t++)r[i*4+t]=e[i*4+t]}return r}let g=h(p,n),_=new Int32Array(s*4);for(let e=0;e<s;e++){let t=o[e];for(let t=0;t<4;t++)_[e*4+t]=g[e*4+t]-p[e*4+t]|0;let n=t%i,r=t/i|0,a=(-Math.imul(Be[n],_[e*4+0])+Math.imul(ze[n],_[e*4+1]))/1024|0,s=(-Math.imul(Be[r],_[e*4+2])+Math.imul(ze[r],_[e*4+3]))/1024|0;c[t]=a,l[t]=s,u[t]=Ve(Math.imul(a,a)+Math.imul(s,s))}if(r>=2){let e=h(_,n);for(let t=0;t<s;t++){let n=o[t],r=n%i,a=n/i|0,s=e[t*4+0]-_[t*4+0]|0,c=e[t*4+1]-_[t*4+1]|0,l=e[t*4+2]-_[t*4+2]|0,u=e[t*4+3]-_[t*4+3]|0,f=(-Math.imul(Be[r],s)+Math.imul(ze[r],c))/1024|0,p=(-Math.imul(Be[a],l)+Math.imul(ze[a],u))/1024|0;d[n]=Ve(Math.imul(f,f)+Math.imul(p,p))}}let v=Array.from({length:s},(e,t)=>u[o[t]]).sort((e,t)=>t-e),y=Math.max(18,v[Math.min(s-1,s*35/100|0)]);function b(e,t){let n=t%i,r=t/i|0,o=e*a;for(let e=-1;e<=1;e++){let t=r+e;if(!(t<0||t>=i))for(let e=-1;e<=1;e++){let r=n+e;r>=0&&r<i&&(f[o+t*i+r]=1)}}}for(let e=0;e<s;e++){let t=o[e];u[t]>=y&&b(0,t),c[t]>=14&&b(1,t),c[t]<=-14&&b(2,t),l[t]>=14&&b(3,t)}return{activeTokens:s,dxMap:c,dyMap:l,magMap:u,biharmonicMap:d,featureBits:f}}var Ue=(()=>{let e=[0n,1n];for(let t=2;t<=80;t++)e.push(e[t-1]+e[t-2]);return e})(),We=Ue[2],I=Ue[25],L=Ue[50];function Ge(e=0,t=0,n=0){return BigInt(e)*L+BigInt(t)*I+BigInt(n)*We}function Ke(e){return Number(e/L)}function qe(e){return Number(e%L/I)}function Je(e){return Number(e%I)}function Ye(e){let t=e%I;if(t===0n)return 0n;let n=e-t;return n===0n?0n:n*t}function Xe(e,t,n,r,i){e[r*n+i]+=L;let a=t[r];for(let t=0;t<a.length;t++)e[a[t]*n+i]+=We}function Ze(e,t,n,r,i){e[r*n+i]-=L;let a=t[r];for(let t=0;t<a.length;t++)e[a[t]*n+i]-=We}function Qe(e,t,n,r){let i=new BigUint64Array(e*t);for(let e=0;e<r.length;e++)Xe(i,n,t,r[e].node,r[e].ch);let a=new Int32Array(e),o=new Int32Array(e),s=new Uint8Array(e),c=0n,l=0;for(let n=0;n<e;n++){let e=0,r=0,u=!1,d=!1;for(let a=0;a<t;a++){let o=i[n*t+a],s=Number(o%I);r+=s,o>=L?(u=!0,s>0&&(d=!0)):o===0n&&e++,c+=Ye(o)}a[n]=u?1:e,o[n]=r,(d||t>1&&!u&&e===0)&&(s[n]=1,l++)}return{words:i,coolCounts:a,raySums:o,nodeCollisions:s,totalCollisionEnergy:c,conflictNodes:l}}function $e(e,t){let n=new Uint8Array(e*e);for(let r=0;r<t.length;r++){let i=t[r],a=new Map;for(let t=0;t<e;t++){let e=i[t],n=a.get(e);n||(n=[],a.set(e,n)),n.push(t)}for(let t of a.values())for(let r=0;r<t.length;r++){let i=t[r],a=i*e;for(let o=r+1;o<t.length;o++){let r=t[o];n[a+r]=1,n[r*e+i]=1}}}let r=Array(e),i=0;for(let t=0;t<e;t++){let a=t*e,o=[];for(let r=0;r<e;r++)t!==r&&n[a+r]===0&&o.push(r);r[t]=Int32Array.from(o),i+=o.length}return{peers:r,totalEdges:i}}function et(e,t,n){let r=t.map(e=>new Set(e)),i=new Set,a=[];for(let o=0;o<e;o++){let e=t[o];for(let t=0;t<e.length;t++){let s=e[t];if(s<=o)continue;let c=[];for(let t=0;t<e.length;t++){let n=e[t];n!==s&&r[s].has(n)&&c.push(n)}if(!(c.length+2<n))if(c.length+2===n){let e=[o,s,...c].sort((e,t)=>e-t),t=e.join(`,`);i.has(t)||(i.add(t),a.push(Int32Array.from(e)))}else{let e=[o,s];for(let t=0;t<c.length;t++){let i=c[t],a=0;for(let e=0;e<c.length;e++)t!==e&&r[i].has(c[e])&&a++;a>=n-3&&e.push(i)}if(e.length===n){e.sort((e,t)=>e-t);let t=e.join(`,`);i.has(t)||(i.add(t),a.push(Int32Array.from(e)))}}}}return a}function tt(e,t){for(e=Math.abs(e),t=Math.abs(t);t!==0;){let n=e%t;e=t,t=n}return e}function nt(e,t,n,r){let i=n-e,a=r-t;if(i===0&&a===0)return`self`;let o=tt(i,a);return`${i/o},${a/o}`}function rt(e,t=12){let n=new Map,r=new Map;for(let t of e){for(let e=0;e<t.allNodes;e++)for(let r=0;r<t.allNodes;r++){if(e===r)continue;let i=t.relKey(e,r);i!==null&&n.set(i,(n.get(i)||0)+1)}for(let e=0;e<t.activeSlots.length;e++){let n=t.activeSlots[e];for(let i=e+1;i<t.activeSlots.length;i++){let e=t.activeSlots[i];if(n.ch!==e.ch)continue;let a=t.relKey(n.node,e.node),o=t.relKey(e.node,n.node);a!==null&&r.set(a,(r.get(a)||0)+1),o!==null&&r.set(o,(r.get(o)||0)+1)}}}let i=new Set;for(let[e,a]of n.entries())a>=t&&(r.get(e)||0)===0&&i.add(e);return{forbidden:i,seenCount:n.size}}function it(e,t,n){let r=Array(e),i=0;for(let a=0;a<e;a++){let o=[];for(let r=0;r<e;r++){if(a===r)continue;let e=t(a,r);e!==null&&n.has(e)&&o.push(r)}r[a]=Int32Array.from(o),i+=o.length}return{peers:r,totalEdges:i}}function at(e,t={}){let{maxProbes:n=2e4,seed:r=42}=t,{numNodes:i,numChannels:a,peers:o,cliques:s=null}=e,c=new pe(r),l={probes:0,maxProbes:n},u=performance.now(),d=new BigUint64Array(i*a),f=new Uint8Array(i);for(let t=0;t<e.fixedSlots.length;t++){let n=e.fixedSlots[t];Xe(d,o,a,n.node,n.ch),f[n.node]=1}for(let t=0;t<e.fixedSlots.length;t++){let n=e.fixedSlots[t];if(d[n.node*a+n.ch]%I>0n)return{solved:!1,reason:`fixed_collision`,probes:0,cooledRoot:0,ms:performance.now()-u,slots:[]}}let p=new Int32Array(i),m=new Int32Array(i),h=0;function g(e,t){Xe(d,o,a,e,t),f[e]=1,p[h]=e,m[h]=t,h++}function _(e){for(;h>e;){h--;let e=p[h],t=m[h];Ze(d,o,a,e,t),f[e]=0}}let v=e.mutableGroups,y=v.length,b=new Uint8Array(y);for(let e=0;e<y;e++){let t=v[e][0].node,n=!0;for(let r=1;r<v[e].length;r++)if(v[e][r].node!==t){n=!1;break}b[e]=+!!n}function x(e){let t=e,n=0,r=!0;for(;r;){r=!1;let e=[];for(let i=0;i<t.length;i++){let o=t[i],s=v[o];if(b[o]&&f[s[0].node])continue;let c=0,l=null;for(let e=0;e<s.length;e++){let t=s[e];if(d[t.node*a+t.ch]===0n&&(c++,l=t,c>1))break}if(c===0)return{contradiction:!0,cooled:n};c===1?(g(l.node,l.ch),n++,r=!0):e.push(o)}if(t=e,!r&&t.length>0&&s&&s.length>0)for(let e=0;e<s.length;e++){let t=s[e];for(let e=0;e<a;e++){let i=!1,o=0,s=-1;for(let n=0;n<t.length;n++){let r=t[n],c=d[r*a+e];if(c>=L){i=!0;break}if(c===0n&&!f[r]&&(o++,s=r,o>1))break}if(!i){if(o===0)return{contradiction:!0,cooled:n};o===1&&(g(s,e),n++,r=!0)}}}}return{contradiction:!1,active:t,cooled:n}}let S=0;function C(e,t){let n=x(e);if(t&&(S=n.cooled),n.contradiction)return!1;let r=n.active;if(r.length===0)return!0;if(l.probes>=l.maxProbes)return!1;let i=`cell`,o=0,u=1<<30,p=null;for(let e=0;e<r.length;e++){let t=v[r[e]],n=[];for(let e=0;e<t.length&&!(d[t[e].node*a+t[e].ch]===0n&&(n.push(t[e]),n.length>=u));e++);if(n.length===0)return!1;if(n.length<u&&(u=n.length,o=e,p=n,u===2))break}if(u>2&&s&&s.length>0)outer:for(let e=0;e<s.length;e++){let t=s[e];for(let e=0;e<a;e++){let n=!1,r=[];for(let i=0;i<t.length;i++){let o=t[i],s=d[o*a+e];if(s>=L){n=!0;break}if(s===0n&&!f[o]&&(r.push({node:o,ch:e}),r.length>=u))break}if(!n&&r.length>=2&&r.length<u&&(u=r.length,i=`clique`,p=r,u===2))break outer}}for(let e=p.length-1;e>0;e--){let t=c.nextMod(e+1),n=p[e];p[e]=p[t],p[t]=n}let m=r;if(i===`cell`){m=Array(r.length-1);for(let e=0,t=0;e<r.length;e++)e!==o&&(m[t++]=r[e])}for(let e=0;e<p.length;e++){l.probes++;let t=h;if(g(p[e].node,p[e].ch),C(m,!1))return!0;if(_(t),l.probes>=l.maxProbes)return!1}return!1}let w=Array.from({length:y},(e,t)=>t),T=0,E=11,D=!1;for(;T<n;){let t=Math.min(Number(Ue[E]),n-T);l.probes=0,l.maxProbes=t,_(0);let r=C(w,T===0);if(T+=l.probes,r){let t=[...e.fixedSlots];for(let e=0;e<h;e++)t.push({node:p[e],ch:m[e]});return{solved:!0,reason:`exact_zero_energy`,probes:T,cooledRoot:S,ms:performance.now()-u,slots:t}}if(l.probes<t){D=!0;break}E<30&&E++}return{solved:!1,reason:D?`unsat`:`probe_budget`,probes:T,cooledRoot:S,ms:performance.now()-u,slots:[]}}function ot(e,t){let n=performance.now(),r=t*t,i=new BigUint64Array(r),a=-1,o=-1;for(let t=0;t<r;t++){let n=e[t];n===`S`?(a=t,i[t]=L+I):n===`G`?(o=t,i[t]=L+I):n===` `&&(i[t]=I)}if(a<0||o<0)return{solved:!1,reason:`missing_endpoints`,path:new Set,cooledSet:new Set,words:i,ms:0};let s=[-t,t,-1,1];for(let e=0;e<r;e++){if(i[e]%L<I)continue;let n=e%t;for(let a=0;a<4;a++){if(a===2&&n===0||a===3&&n===t-1)continue;let o=e+s[a];o>=0&&o<r&&i[o]%L>=I&&(i[e]+=We)}}let c=new Set,l=[];for(let e=0;e<r;e++)i[e]<L&&i[e]%L>=I&&i[e]%I<2n&&l.push(e);let u=0;for(;u<l.length;){let e=l[u++];if(i[e]>=L||i[e]%L<I||i[e]%I>=2n)continue;i[e]-=I,c.add(e);let n=e%t;for(let a=0;a<4;a++){if(a===2&&n===0||a===3&&n===t-1)continue;let o=e+s[a];o>=0&&o<r&&i[o]%L>=I&&(i[o]-=We,i[o]<L&&i[o]%I<2n&&l.push(o))}}let d=new Int32Array(r).fill(-1),f=new Int32Array(r).fill(-1),p=[a];d[a]=0;let m=[t,-1,1,-t],h=0;for(;h<p.length;){let e=p[h++];if(e===o)break;let n=e%t;for(let a=0;a<4;a++){let o=m[a];if(o===-1&&n===0||o===1&&n===t-1)continue;let s=e+o;s>=0&&s<r&&d[s]===-1&&i[s]%L>=I&&(d[s]=d[e]+1,f[s]=e,p.push(s))}}let g=new Set;if(d[o]===-1)return{solved:!1,reason:`no_path`,path:g,cooledSet:c,words:i,ms:performance.now()-n};let _=f[o];for(;_!==-1&&_!==a;)g.add(_),_=f[_];return{solved:!0,reason:`exact_shortest_path`,pathLength:d[o],cooledCells:c.size,path:g,cooledSet:c,words:i,ms:performance.now()-n}}var st=170,ct=204,lt=240,ut={XOR:(e,t)=>(e^t)&255,AND:(e,t)=>e&t&255,OR:(e,t)=>(e|t)&255,NAND:(e,t)=>~(e&t)&255,NOT:e=>~e&255};function dt(e,t,n,r){return e>>>(t&1|(n&1)<<1|(r&1)<<2)&1}function ft(e,t,n){let r=[`a`,`b`,`s`],i=[];for(let t=0;t<e.length;t++){let n=e[t],a=`g${t}`;r.push(a),n.op===`NOT`?i.push(`${a}=NOT(${r[n.u]})`):i.push(`${a}=${n.op}(${r[n.u]},${r[n.v]})`)}let a=t===null?``:`out=${r[t]}, `;return`${i.join(`; `)} -> [${a}s_next=${r[n]}]`}function pt(e,t){let n=new Uint8Array(3+e.length);for(let e of t)e!==null&&e>=0&&(n[e]=1);for(let t=e.length-1;t>=0;t--){if(!n[3+t])return!1;let r=e[t];n[r.u]=1,r.op!==`NOT`&&(n[r.v]=1)}return!0}function mt(e,t,n,r=8,i=`adder`){let a=[],o=e.s0,s=0n,c=0n,l=0,u=BigInt(t>>>0),d=BigInt(n>>>0),f=(1n<<BigInt(r))-1n,p=0n,m=0;if(i===`adder`){let e=u+d;p=e&f,m=Number(e>>BigInt(r)&1n)}else i===`subtractor`?(p=u-d&f,m=+(u<d)):i===`comparator`&&(p=0n,m=+(u>d));for(let t=0;t<r;t++){let n=Number(u>>BigInt(t)&1n),r=Number(d>>BigInt(t)&1n),f=o,m=e.outTV===null?null:dt(e.outTV,n,r,f),h=i===`comparator`?null:Number(p>>BigInt(t)&1n),g=h!==null&&m!==h,_=L+(m===1?I:0n)+(g?We:0n),v=Ye(_);v>0n&&(c+=v,l++),m===1&&(s|=1n<<BigInt(t)),o=dt(e.stateTV,n,r,f),a.push({t,aBit:n,bBit:r,sIn:f,predOut:m,expBit:h,sOut:o,mismatch:g,word:_,col:v})}let h=o!==m,g=L+(o===1?I:0n)+(h?We:0n),_=Ye(g);return _>0n&&(c+=_,l++),{steps:a,outVal:s,expectedOut:p,terminus:o,expectedTerm:m,termMismatch:h,termWord:g,termCol:_,totalCollision:c,conflictSteps:l}}function ht(e=`adder`,t=4){let n=performance.now(),r=new pe(20261120),i=[[0,0],[1,1],[5,3],[13,7],[15,1],[85,170],[255,1],[255,255],[128,128],[42,99],[200,100],[19,237],[3,0],[0,3],[129,128],[128,129],...Array.from({length:16},()=>[r.nextMod(256),r.nextMod(256)])].map(([t,n])=>e===`adder`?{A:t,B:n,targetOut:t+n&255,targetTerm:t+n>>>8,clampStep:!0}:e===`subtractor`?{A:t,B:n,targetOut:t-n&255,targetTerm:+(t<n),clampStep:!0}:{A:t,B:n,targetOut:0,targetTerm:+(t>n),clampStep:!1}),a=e===`adder`?[`XOR`,`AND`,`OR`]:[`XOR`,`AND`,`OR`,`NOT`],o=e===`subtractor`?6:5,s=e!==`comparator`,c=[],l=new Set,u=0,d=new Int32Array(3+o);d[0]=st,d[1]=ct,d[2]=lt;let f=[];function p(e){for(let t=0;t<i.length;t++){let n=i[t];if(dt(e,n.A&1,n.B&1,0)!==(n.targetOut&1))return!0}return!1}function m(e,t){for(let n=0;n<i.length;n++){let r=i[n],a=0;for(let n=0;n<8;n++){let i=r.A>>>n&1,o=r.B>>>n&1;if(r.clampStep&&dt(e,i,o,a)!==(r.targetOut>>>n&1))return!1;a=dt(t,i,o,a)}if(a!==r.targetTerm)return!1}return!0}function h(e){if(c.length>=t)return;if(e===o){let e=3+o-1;if(!s){if(!pt(f,[e]))return;if(u++,m(null,d[e])){let t=ft(f,null,e);l.has(t)||(l.add(t),c.push({s0:0,outTV:null,stateTV:d[e],gates:f.map(e=>({...e})),outWire:null,stateWire:e,description:t}))}return}for(let n=3;n<e;n++)for(let[r,i]of[[n,e],[e,n]]){if(!pt(f,[r,i]))continue;let e=d[r];if(!p(e)&&(u++,m(e,d[i]))){let n=ft(f,r,i);if(!l.has(n)&&(l.add(n),c.push({s0:0,outTV:e,stateTV:d[i],gates:f.map(e=>({...e})),outWire:r,stateWire:i,description:n}),c.length>=t))return}}return}let n=3+e;for(let r=0;r<a.length;r++){let i=a[r],o=ut[i];if(i===`NOT`)for(let r=0;r<n;r++){if(r>=3&&f[r-3].op===`NOT`)continue;let a=o(d[r]);if(a===0||a===255)continue;let s=!1;for(let e=0;e<n;e++)if(d[e]===a){s=!0;break}if(!s&&(d[n]=a,f.push({op:i,u:r,v:-1}),h(e+1),f.pop(),c.length>=t))return}else for(let r=0;r<n;r++)for(let a=r+1;a<n;a++){let s=o(d[r],d[a]);if(s===0||s===255)continue;let l=!1;for(let e=0;e<n;e++)if(d[e]===s){l=!0;break}if(!l&&(d[n]=s,f.push({op:i,u:r,v:a}),h(e+1),f.pop(),c.length>=t))return}}}return h(0),{task:e,numGates:o,solutions:c,tested:u,ms:performance.now()-n}}var R=class e{constructor(t){if(this.constructor===e)throw Error(`Abstract classes can't be instantiated.`);if(!t)throw Error(`Process must have a name.`);this.name=t}getResources(){throw Error(`Method 'getResources()' must be implemented.`)}getExecutionWGSL(e){throw Error(`Method 'getExecutionWGSL()' must be implemented.`)}},gt=class extends R{constructor(){super(`MWNAddProcess`),this.is_intra_op_parallel=!0}getResources(e){return this.size=e&&e.size?e.size:1,{bindings:[{name:`input_0`,role:`input`,access:`read`,dataType:`array<u32>`,is_batched:!0,size:this.size},{name:`input_1`,role:`input`,access:`read`,dataType:`array<u32>`,is_batched:!0,size:this.size},{name:`output_0`,role:`output`,access:`read_write`,dataType:`array<u32>`,is_batched:!0,size:this.size}],workgroup_vars:[{name:`wg_add_carry`,type:`u32`}],libs:[`mwn_add.wgsl`]}}getExecutionWGSL(e){let t=(e,t,n)=>`
            if (thread_idx == 0u) {
                mwn_add(${e}, ${t}, ${n});
            }
        `;return this.size>1?`
        for (var elem_idx = 0u; elem_idx < ${this.size}u; elem_idx = elem_idx + 1u) {
            let offset_A = ${e.get(`input_0`)} + elem_idx * LIMB_COUNT;
            let offset_B = ${e.get(`input_1`)} + elem_idx * LIMB_COUNT;
            let offset_Out = ${e.get(`output_0`)} + elem_idx * LIMB_COUNT;
            ${t(`offset_A`,`offset_B`,`offset_Out`)}
        }
`:`
        let offset_A = ${e.get(`input_0`)};
        let offset_B = ${e.get(`input_1`)};
        let offset_Out = ${e.get(`output_0`)};
        ${t(`offset_A`,`offset_B`,`offset_Out`)}
`}},_t=class extends R{constructor(){super(`MWNMultiplyProcess`)}getResources(e){return this.size=e&&e.size?e.size:1,{bindings:[{name:`input_0`,role:`input`,access:`read`,dataType:`array<u32>`,is_batched:!0,size:this.size},{name:`input_1`,role:`input`,access:`read`,dataType:`array<u32>`,is_batched:!0,size:this.size},{name:`output_0`,role:`output`,access:`read_write`,dataType:`array<u32>`,is_batched:!0,size:this.size}],libs:[`mwn_double_multiply.wgsl`,`mwn_multiply.wgsl`]}}getExecutionWGSL(e){let t=(e,t,n)=>`
            var a_mwn: MWN;
            var b_mwn: MWN;
            for (var i = 0u; i < LIMB_COUNT; i = i + 1u) {
                a_mwn.limbs[i] = HEAP[${e} + i];
                b_mwn.limbs[i] = HEAP[${t} + i];
            }
            let product = mwn_multiply(a_mwn, b_mwn);
            for (var i = 0u; i < LIMB_COUNT; i = i + 1u) {
                HEAP[${n} + i] = product.limbs[i];
            }
        `;return this.size>1?`
    if (thread_idx == 0u) {
        for (var elem_idx = 0u; elem_idx < ${this.size}u; elem_idx = elem_idx + 1u) {
            let offset_A = ${e.get(`input_0`)} + elem_idx * LIMB_COUNT;
            let offset_B = ${e.get(`input_1`)} + elem_idx * LIMB_COUNT;
            let offset_Out = ${e.get(`output_0`)} + elem_idx * LIMB_COUNT;
            ${t(`offset_A`,`offset_B`,`offset_Out`)}
        }
    }
`:`
    if (thread_idx == 0u) {
        let offset_A = ${e.get(`input_0`)};
        let offset_B = ${e.get(`input_1`)};
        let offset_Out = ${e.get(`output_0`)};
        ${t(`offset_A`,`offset_B`,`offset_Out`)}
    }
`}},vt=class extends R{constructor(){super(`MWNFPRoundProcess`)}getResources(){return{bindings:[{name:`input_0`,role:`input`,access:`read`,dataType:`array<u32>`,is_batched:!0},{name:`output_0`,role:`output`,access:`read_write`,dataType:`array<u32>`,is_batched:!0}],libs:[`mwn_fp_round.wgsl`]}}getExecutionWGSL(e){return`
    if (thread_idx == 0u) {
        let input_offset = job_id * LIMB_COUNT;
        var a_mwn: MWN;
        for (var i = 0u; i < LIMB_COUNT; i = i + 1u) {
            a_mwn.limbs[i] = HEAP[${e.get(`input_0`)} + i];
        }
        let result = mwn_fp_round(a_mwn);
        for (var i = 0u; i < LIMB_COUNT; i = i + 1u) {
            HEAP[${e.get(`output_0`)} + i] = result.limbs[i];
        }
    }
`}},yt=class extends R{constructor(){super(`MWNFPFloorProcess`)}getResources(){return{bindings:[{name:`input_0`,role:`input`,access:`read`,dataType:`array<u32>`,is_batched:!0},{name:`output_0`,role:`output`,access:`read_write`,dataType:`array<u32>`,is_batched:!0}],libs:[`mwn_fp_floor.wgsl`]}}getExecutionWGSL(e){return`
    if (thread_idx == 0u) {
        let input_offset = job_id * LIMB_COUNT;
        var a_mwn: MWN;
        for (var i = 0u; i < LIMB_COUNT; i = i + 1u) {
            a_mwn.limbs[i] = HEAP[${e.get(`input_0`)} + i];
        }
        let result = mwn_fp_floor(a_mwn);
        for (var i = 0u; i < LIMB_COUNT; i = i + 1u) {
            HEAP[${e.get(`output_0`)} + i] = result.limbs[i];
        }
    }
`}},bt=class extends R{constructor(){super(`MWNFPCeilProcess`)}getResources(){return{bindings:[{name:`input_0`,role:`input`,access:`read`,dataType:`array<u32>`,is_batched:!0},{name:`output_0`,role:`output`,access:`read_write`,dataType:`array<u32>`,is_batched:!0}],libs:[`mwn_fp_ceil.wgsl`]}}getExecutionWGSL(e){return`
    if (thread_idx == 0u) {
        let input_offset = job_id * LIMB_COUNT;
        var a_mwn: MWN;
        for (var i = 0u; i < LIMB_COUNT; i = i + 1u) {
            a_mwn.limbs[i] = HEAP[${e.get(`input_0`)} + i];
        }
        let result = mwn_fp_ceil(a_mwn);
        for (var i = 0u; i < LIMB_COUNT; i = i + 1u) {
            HEAP[${e.get(`output_0`)} + i] = result.limbs[i];
        }
    }
`}},xt=class extends R{constructor(){super(`MWNFPMultiplyProcess`),this.is_intra_op_parallel=!0}getResources(e){return this.size=e&&e.size?e.size:1,{bindings:[{name:`input_0`,role:`input`,access:`read`,dataType:`array<u32>`,is_batched:!0,size:this.size},{name:`input_1`,role:`input`,access:`read`,dataType:`array<u32>`,is_batched:!0,size:this.size},{name:`output_0`,role:`output`,access:`read_write`,dataType:`array<u32>`,is_batched:!0,size:this.size}],libs:[`mwn_fp_multiply.wgsl`]}}getExecutionWGSL(e){let t=(t,n,r)=>`
    let scratch_ptr = ${e.get(`scratch_ptr`)};
    mwn_fp_multiply(${t}, ${n}, ${r}, scratch_ptr, thread_idx);
`;return this.size>1?`
    for (var elem_idx = 0u; elem_idx < ${this.size}u; elem_idx = elem_idx + 1u) {
        let offset_A = ${e.get(`input_0`)} + elem_idx * LIMB_COUNT;
        let offset_B = ${e.get(`input_1`)} + elem_idx * LIMB_COUNT;
        let offset_Out = ${e.get(`output_0`)} + elem_idx * LIMB_COUNT;
        ${t(`offset_A`,`offset_B`,`offset_Out`)}
    }
`:`
    let offset_A = ${e.get(`input_0`)};
    let offset_B = ${e.get(`input_1`)};
    let offset_Out = ${e.get(`output_0`)};
    ${t(`offset_A`,`offset_B`,`offset_Out`)}
`}},St=class extends R{constructor(){super(`MWNFPDivideProcess`),this.is_intra_op_parallel=!0}getResources(e){return this.size=e&&e.size?e.size:1,this.size_B=e&&e.size_B?e.size_B:1,{bindings:[{name:`input_0`,role:`input`,access:`read`,dataType:`array<u32>`,is_batched:!0,size:this.size},{name:`input_1`,role:`input`,access:`read`,dataType:`array<u32>`,is_batched:!0,size:this.size_B},{name:`output_0`,role:`output`,access:`read_write`,dataType:`array<u32>`,is_batched:!0,size:this.size}],uniforms:[{name:`size`,dataType:`u32`},{name:`size_B`,dataType:`u32`}],workgroup_vars:[{name:`wg_div_bit_in_word`,type:`u32`},{name:`wg_div_rem_carry_out`,type:`u32`},{name:`wg_div_rem_ge_den`,type:`u32`}],libs:[`mwn_fp_divide.wgsl`]}}getExecutionWGSL(e){return`
        let arg_size = INSTRUCTIONS[op_ptr + 4u];
        let arg_size_B = INSTRUCTIONS[op_ptr + 5u];
        for (var elem_idx = 0u; elem_idx < arg_size; elem_idx = elem_idx + 1u) {
            let offset_A = ${e.get(`input_0`)} + elem_idx * LIMB_COUNT;
            
            // Avoid modulo by 0
            let div_by = select(1u, arg_size_B, arg_size_B > 0u);
            let offset_B = ${e.get(`input_1`)} + (elem_idx % div_by) * LIMB_COUNT;
            
            let offset_Out = ${e.get(`output_0`)} + elem_idx * LIMB_COUNT;
            ${((t,n,r)=>`
            let scratch_ptr = ${e.get(`scratch_ptr`)};
            mwn_fp_divide(${t}, ${n}, ${r}, scratch_ptr, thread_idx);
        `)(`offset_A`,`offset_B`,`offset_Out`)}
        }
`}},Ct=class extends R{constructor(){super(`MWNFPExp2Process`),this.is_intra_op_parallel=!0}getResources(){return{bindings:[{name:`input_0`,role:`input`,access:`read`,dataType:`array<u32>`,is_batched:!0},{name:`input_1`,role:`input`,access:`read`,dataType:`array<u32>`,is_batched:!0},{name:`output_0`,role:`output`,access:`read_write`,dataType:`array<u32>`,is_batched:!0}],workgroup_vars:[{name:`wg_exp2_bit_val`,type:`u32`}],libs:[`mwn_fp_exp2.wgsl`,`mwn_fp_multiply.wgsl`,`mwn_divide.wgsl`]}}getExecutionWGSL(e){return`
    let scratch_ptr = ${e.get(`scratch_ptr`)};
    mwn_fp_exp2(${e.get(`input_0`)}, ${e.get(`output_0`)}, scratch_ptr, thread_idx);
`}},wt=class extends R{constructor(){super(`MWNFPLog2Process`),this.is_intra_op_parallel=!0}getResources(){return{bindings:[{name:`input_0`,role:`input`,access:`read`,dataType:`array<u32>`,is_batched:!0},{name:`input_1`,role:`input`,access:`read`,dataType:`array<u32>`,is_batched:!0},{name:`output_0`,role:`output`,access:`read_write`,dataType:`array<u32>`,is_batched:!0}],workgroup_vars:[{name:`wg_log2_found_msb`,type:`u32`},{name:`wg_log2_y_ge_2`,type:`u32`}],libs:[`mwn_fp_log2.wgsl`,`mwn_fp_multiply.wgsl`]}}getExecutionWGSL(e){return`
    let scratch_ptr = ${e.get(`scratch_ptr`)};
    mwn_fp_log2(${e.get(`input_0`)}, ${e.get(`input_1`)}, ${e.get(`output_0`)}, scratch_ptr, thread_idx);
`}},Tt=class extends R{constructor(){super(`MWNMinProcess`),this.is_intra_op_parallel=!0}getResources(e){let t=e.size||1;return{bindings:[{name:`input_0`,role:`input`,access:`read`,dataType:`array<u32>`,is_batched:!0,size:t},{name:`input_1`,role:`input`,access:`read`,dataType:`array<u32>`,is_batched:!0,size:t},{name:`output_0`,role:`output`,access:`read_write`,dataType:`array<u32>`,is_batched:!0,size:t}],uniforms:[{name:`size`,dataType:`u32`}],libs:[`mwn_min.wgsl`]}}getExecutionWGSL(e){return`
    if (thread_idx < ${e.get(`size`)}) {
        let baseA = ${e.get(`input_0`)} + thread_idx * LIMB_COUNT;
        let baseB = ${e.get(`input_1`)} + thread_idx * LIMB_COUNT;
        let baseOut = ${e.get(`output_0`)} + thread_idx * LIMB_COUNT;
        
        mwn_min(baseA, baseB, baseOut);
    }
`}},Et=class extends R{constructor(){super(`MWNMaxProcess`),this.is_intra_op_parallel=!0}getResources(e){let t=e.size||1;return{bindings:[{name:`input_0`,role:`input`,access:`read`,dataType:`array<u32>`,is_batched:!0,size:t},{name:`input_1`,role:`input`,access:`read`,dataType:`array<u32>`,is_batched:!0,size:t},{name:`output_0`,role:`output`,access:`read_write`,dataType:`array<u32>`,is_batched:!0,size:t}],uniforms:[{name:`size`,dataType:`u32`}],libs:[`mwn_max.wgsl`]}}getExecutionWGSL(e){return`
    if (thread_idx < ${e.get(`size`)}) {
        let baseA = ${e.get(`input_0`)} + thread_idx * LIMB_COUNT;
        let baseB = ${e.get(`input_1`)} + thread_idx * LIMB_COUNT;
        let baseOut = ${e.get(`output_0`)} + thread_idx * LIMB_COUNT;
        
        mwn_max(baseA, baseB, baseOut);
    }
`}},Dt=class extends R{constructor(){super(`MWNMsbProcess`),this.is_intra_op_parallel=!0}getResources(e){let t=e.size||1;return{bindings:[{name:`input_0`,role:`input`,access:`read`,dataType:`array<u32>`,is_batched:!0,size:t},{name:`output_0`,role:`output`,access:`read_write`,dataType:`array<u32>`,is_batched:!0,size:t}],uniforms:[{name:`size`,dataType:`u32`}],libs:[`mwn_msb_ptr.wgsl`]}}getExecutionWGSL(e){return`
    if (thread_idx < ${e.get(`size`)}) {
        let baseA = ${e.get(`input_0`)} + thread_idx * LIMB_COUNT;
        let baseOut = ${e.get(`output_0`)} + thread_idx * LIMB_COUNT;
        
        mwn_msb_ptr(baseA, baseOut);
    }
`}},Ot=class extends R{constructor(){super(`MWNLsbProcess`),this.is_intra_op_parallel=!0}getResources(e){let t=e.size||1;return{bindings:[{name:`input_0`,role:`input`,access:`read`,dataType:`array<u32>`,is_batched:!0,size:t},{name:`output_0`,role:`output`,access:`read_write`,dataType:`array<u32>`,is_batched:!0,size:t}],uniforms:[{name:`size`,dataType:`u32`}],libs:[`mwn_lsb_ptr.wgsl`]}}getExecutionWGSL(e){return`
    if (thread_idx < ${e.get(`size`)}) {
        let baseA = ${e.get(`input_0`)} + thread_idx * LIMB_COUNT;
        let baseOut = ${e.get(`output_0`)} + thread_idx * LIMB_COUNT;
        
        mwn_lsb_ptr(baseA, baseOut);
    }
`}},kt=class extends R{constructor(){super(`MWNMatMulProcess`),this.is_intra_op_parallel=!0}getResources(e){return this.rowsA=e.rowsA||1,this.colsB=e.colsB||1,this.colsA=e.colsA_rowsB||1,{bindings:[{name:`input_0`,role:`input`,access:`read`,dataType:`array<u32>`,is_batched:!0,size:this.rowsA*this.colsA},{name:`input_1`,role:`input`,access:`read`,dataType:`array<u32>`,is_batched:!0,size:this.colsA*this.colsB},{name:`output_0`,role:`output`,access:`read_write`,dataType:`array<u32>`,is_batched:!0,size:this.rowsA*this.colsB}],uniforms:[{name:`rowsA`,dataType:`u32`},{name:`colsA_rowsB`,dataType:`u32`},{name:`colsB`,dataType:`u32`}],libs:[`mwn_matMul.wgsl`,`mwn_fp_multiply.wgsl`,`mwn_add.wgsl`]}}getExecutionWGSL(e){return`
        {
            let baseA = ${e.get(`input_0`)};
            let baseB = ${e.get(`input_1`)};
            let baseOut = ${e.get(`output_0`)};
            let scratch_ptr = ${e.get(`scratch_ptr`)};
            
            let arg_rowsA = INSTRUCTIONS[op_ptr + 4u];
            let arg_colsA = INSTRUCTIONS[op_ptr + 5u];
            let arg_colsB = INSTRUCTIONS[op_ptr + 6u];
            
            mwn_matMul(baseA, baseB, baseOut, arg_rowsA, arg_colsA, arg_colsB, thread_idx, scratch_ptr);
        }
`}},At=class extends R{constructor(e={}){super(e.isFP?`mwn_fp_square_identity_s`:`mwn_square_identity_s`),this.is_intra_op_parallel=!1,this.isFP=e.isFP||!1,this.fpBits=e.fpBits||128}getResources(e){return console.log(`MWNSquareIdentitySProcess.getResources params:`,e),e&&e.fpBits&&(this.isFP=!0,this.fpBits=e.fpBits,this.limbCount=e.limbCount),e&&e.limbCount&&(this.limbCount=e.limbCount),this.size=e&&e.size?e.size:1,{libs:[],bindings:[{name:`input_X`,type:`storage`,access:`read`,dataType:`array<u32>`,role:`input`,size:this.size},{name:`output_mwn`,type:`storage`,access:`read_write`,dataType:`array<u32>`,role:`output`,size:this.size}],uniforms:[{name:`size`,dataType:`u32`}],workgroup_vars:[]}}getExecutionWGSL(e){return`
    let arg_size = INSTRUCTIONS[op_ptr + 3u];
    if (thread_idx == 0u) {
        for (var elem_idx = 0u; elem_idx < arg_size; elem_idx = elem_idx + 1u) {
            let offset_A = ${e.get(`input_X`)} + elem_idx * LIMB_COUNT;
            let offset_Out = ${e.get(`output_mwn`)} + elem_idx * LIMB_COUNT;
            ${((e,t)=>`
            var A: array<u32, LIMB_COUNT>;
            for(var i=0u; i<LIMB_COUNT; i = i + 1u) { 
                A[i] = HEAP[${e} + i]; 
            }
            const DOUBLE_LIMB_COUNT = LIMB_COUNT * 2u;
            
            // Column-Major Identity S Accumulation (Registers Only, Zero Local Memory Spills)
            var acc0: u32 = 0u; // low 32 bits
            var acc1: u32 = 0u; // mid 32 bits
            var acc2: u32 = 0u; // high 32 bits
            
            for (var k = 0u; k < DOUBLE_LIMB_COUNT; k = k + 1u) {
                let start_i = select(0u, k - LIMB_COUNT + 1u, k >= LIMB_COUNT);
                let limit = (k + 1u) / 2u;
                
                // 1. Cross terms (2 * A[i] * A[j])
                for (var i = start_i; i < limit; i = i + 1u) {
                    let j = k - i;
                    let a_val = A[i];
                    let b_val = A[j];
                    
                    let p_low = (a_val & 0xFFFFu) * (b_val & 0xFFFFu);
                    let p_mid1 = (a_val >> 16u) * (b_val & 0xFFFFu);
                    let p_mid2 = (a_val & 0xFFFFu) * (b_val >> 16u);
                    let p_high = (a_val >> 16u) * (b_val >> 16u);
                    let mid_sum = (p_low >> 16u) + (p_mid1 & 0xFFFFu) + (p_mid2 & 0xFFFFu);
                    
                    let cross_low = (p_low & 0xFFFFu) | (mid_sum << 16u);
                    let cross_high = p_high + (p_mid1 >> 16u) + (p_mid2 >> 16u) + (mid_sum >> 16u);
                    
                    let c_low = cross_low << 1u;
                    let c_high = (cross_high << 1u) | (cross_low >> 31u);
                    
                    let sum0 = acc0 + c_low;
                    let c0 = select(0u, 1u, sum0 < acc0);
                    let sum1 = acc1 + c_high + c0;
                    let c1 = select(0u, 1u, sum1 < acc1);
                    acc0 = sum0;
                    acc1 = sum1;
                    acc2 = acc2 + c1;
                }
                
                // 2. Base term (A[i]^2)
                if (k % 2u == 0u) {
                    let i = k / 2u;
                    let a_val = A[i];
                    
                    let p_low = (a_val & 0xFFFFu) * (a_val & 0xFFFFu);
                    let p_mid1 = (a_val >> 16u) * (a_val & 0xFFFFu);
                    let p_high = (a_val >> 16u) * (a_val >> 16u);
                    let mid_sum = (p_low >> 16u) + (p_mid1 & 0xFFFFu) + (p_mid1 & 0xFFFFu);
                    
                    let base_low = (p_low & 0xFFFFu) | (mid_sum << 16u);
                    let base_high = p_high + (p_mid1 >> 16u) + (p_mid1 >> 16u) + (mid_sum >> 16u);
                    
                    let sum0 = acc0 + base_low;
                    let c0 = select(0u, 1u, sum0 < acc0);
                    let sum1 = acc1 + base_high + c0;
                    let c1 = select(0u, 1u, sum1 < acc1);
                    acc0 = sum0;
                    acc1 = sum1;
                    acc2 = acc2 + c1;
                }
                
                // 3. Write and Shift Accumulator
                ${(()=>{if(this.isFP){let e=Math.floor(this.fpBits/32),n=this.fpBits%32;return n===0?`
                                if (k >= ${e}u && k < LIMB_COUNT + ${e}u) {
                                    HEAP[${t} + k - ${e}u] = acc0;
                                }
                            `:`
                                if (k >= ${e}u && k < LIMB_COUNT + ${e}u) {
                                    let lower = acc0 >> ${n}u;
                                    let upper = acc1 << ${32-n}u;
                                    HEAP[${t} + k - ${e}u] = lower | upper;
                                }
                            `}else return`
                            if (k < LIMB_COUNT) {
                                HEAP[${t} + k] = acc0;
                            }
                        `})()}
                
                acc0 = acc1;
                acc1 = acc2;
                acc2 = 0u;
            }
        `)(`offset_A`,`offset_Out`)}
        }
    }
`}},jt=class extends R{constructor(){super(`MWNMatrixAddScalarProcess`),this.is_intra_op_parallel=!0}getResources(e){let t=e.size||1;return{bindings:[{name:`input_matrix`,role:`input`,access:`read`,dataType:`array<u32>`,is_batched:!0,size:t},{name:`input_scalar`,role:`input`,access:`read`,dataType:`array<u32>`,is_batched:!0,size:1},{name:`output_matrix`,role:`output`,access:`read_write`,dataType:`array<u32>`,is_batched:!0,size:t}],uniforms:[{name:`matrix_size`,dataType:`u32`}],libs:[`mwn_add.wgsl`]}}getExecutionWGSL(e){return`
        {
            let baseMatrix = ${e.get(`input_matrix`)};
            let baseScalar = ${e.get(`input_scalar`)};
            let baseOut = ${e.get(`output_matrix`)};
            let size = ${e.get(`matrix_size`)};

            // Each thread in the workgroup handles a subset of the matrix elements
            var idx = thread_idx;
            while (idx < size) {
                let offset_Matrix = baseMatrix + (idx * LIMB_COUNT);
                let offset_Out = baseOut + (idx * LIMB_COUNT);

                mwn_add(offset_Matrix, baseScalar, offset_Out);

                idx = idx + 256u; // WORKGROUP_SIZE stride
            }
        }
`}},Mt=class extends R{constructor(){super(`MWNSubtractProcess`),this.is_intra_op_parallel=!0}getResources(e){let t=e.size||1;return{bindings:[{name:`input_0`,role:`input`,access:`read`,dataType:`array<u32>`,is_batched:!0,size:t},{name:`input_1`,role:`input`,access:`read`,dataType:`array<u32>`,is_batched:!0,size:t},{name:`output_0`,role:`output`,access:`read_write`,dataType:`array<u32>`,is_batched:!0,size:t}],uniforms:[{name:`size`,dataType:`u32`}],libs:[`mwn_subtract.wgsl`]}}getExecutionWGSL(e){return`
    if (thread_idx < ${e.get(`size`)}) {
        let baseA = ${e.get(`input_0`)} + thread_idx * LIMB_COUNT;
        let baseB = ${e.get(`input_1`)} + thread_idx * LIMB_COUNT;
        let baseOut = ${e.get(`output_0`)} + thread_idx * LIMB_COUNT;
        
        mwn_subtract(baseA, baseB, baseOut);
    }
`}},Nt=class extends R{constructor(){super(`MWNTransposeProcess`),this.is_intra_op_parallel=!0}getResources(e){return this.rows=e.rows||1,this.cols=e.cols||1,{bindings:[{name:`input_0`,role:`input`,access:`read`,dataType:`array<u32>`,is_batched:!0,size:this.rows*this.cols},{name:`output_0`,role:`output`,access:`read_write`,dataType:`array<u32>`,is_batched:!0,size:this.rows*this.cols}],uniforms:[{name:`rows`,dataType:`u32`},{name:`cols`,dataType:`u32`}],libs:[]}}getExecutionWGSL(e){return`
        {
            let baseIn = ${e.get(`input_0`)};
            let baseOut = ${e.get(`output_0`)};
            let arg_rows = INSTRUCTIONS[op_ptr + 3u];
            let arg_cols = INSTRUCTIONS[op_ptr + 4u];
            let N = arg_rows * arg_cols;
            
            // thread_idx maps to an element in the matrix
            if (thread_idx < N) {
                let r = thread_idx / arg_cols;
                let c = thread_idx % arg_cols;
                
                // Transposed index
                let out_idx = c * arg_rows + r;
                
                for (var i = 0u; i < LIMB_COUNT; i = i + 1u) {
                    HEAP[baseOut + out_idx * LIMB_COUNT + i] = HEAP[baseIn + thread_idx * LIMB_COUNT + i];
                }
            }
        }
`}},Pt=class extends R{constructor(e){super(e||`PbaProcess`),this.maxBins=256,this.pbaBlockSize=this.maxBins+1}createPbaBinding(e,t,n=1){return{name:e,role:t,size:this.pbaBlockSize*n}}getUniversalOrchestratorWGSL(e,t,n){return`// [PbaProcess Base] Universal Orchestrator placeholder`}},Ft=class extends Pt{constructor(){super(`PbaMatMul`),this.is_intra_op_parallel=!0,this.is_intra_op_parallel=!0}getResources(e){let t=e.rows||1,n=e.cols||1,r=e.inner||1;return{bindings:[this.createPbaBinding(`X`,`input`,t*r),this.createPbaBinding(`W`,`input`,r*n),this.createPbaBinding(`Y`,`output`,t*n)],uniforms:[{name:`rows`,dataType:`u32`},{name:`cols`,dataType:`u32`},{name:`inner`,dataType:`u32`}],workgroup_vars:[{name:`temp_pba_accum`,type:`array<u32, 257>`}],libs:[]}}getExecutionWGSL(e){return`
    let r = ${e.get(`rows`)};
    let c = ${e.get(`cols`)};
    let i_dim = ${e.get(`inner`)};
    
    // Each workgroup computes one output element (row r, col c)
    // Or we parallelize across threads. Assuming thread_idx is used for vector ops.
    let out_idx = workgroup_id.x; // naive mapping if dispatched correctly
    if (out_idx >= r * c) { return; }
    
    let out_row = out_idx / c;
    let out_col = out_idx % c;
    
    // Clear accumulator
    for (var i = thread_idx; i <= 256u; i = i + 1u) {
        temp_pba_accum[i] = 0u;
    }
    workgroupBarrier();
    
    // Dot product loop
    for (var k = 0u; k < i_dim; k = k + 1u) {
        let x_idx = out_row * i_dim + k;
        let w_idx = k * c + out_col;
        
        // Multiply X[x_idx] * W[w_idx] and accumulate into temp_pba_accum
        // This relies on the Binet/Convolution logic (SRM) or MWN fallback
        // To be implemented via the global macro 'pba_dot_accumulate'
        // pba_dot_accumulate(HEAP, ${e.get(`X`)} + x_idx * 257u, ${e.get(`W`)} + w_idx * 257u, &temp_pba_accum, thread_idx);
    }
    workgroupBarrier();
    
    // Reduce and write to Y
    // universal_orchestrator(&temp_pba_accum, HEAP, ${e.get(`Y`)} + out_idx * 257u, thread_idx);
`}},It=class extends Pt{constructor(){super(`PbaReLU`),this.is_intra_op_parallel=!0,this.is_intra_op_parallel=!0}getResources(e){let t=e.numElements||1;return{bindings:[this.createPbaBinding(`X`,`input`,t),this.createPbaBinding(`Y`,`output`,t)],uniforms:[{name:`numElements`,dataType:`u32`}],workgroup_vars:[],libs:[]}}getExecutionWGSL(e){return`
    let max_bins = 256u;
    let block_size = max_bins + 1u;
    let total_elements = ${e.get(`numElements`)};
    
    // Each thread processes one bin for one element
    for (var elem = 0u; elem < total_elements; elem = elem + 1u) {
        let elem_offset = elem * block_size;
        
        // Thread 0 reads the sign bit
        if (thread_idx == 0u) {
            let sign = HEAP[${e.get(`X`)} + elem_offset];
            HEAP[${e.get(`Y`)} + elem_offset] = sign;
        }
        workgroupBarrier();
        
        let sign = HEAP[${e.get(`Y`)} + elem_offset];
        
        for (var i = thread_idx; i < max_bins; i = i + 256u) {
            let val = HEAP[${e.get(`X`)} + elem_offset + 1u + i];
            
            if (sign == 0u) {
                // Negative -> Zero out
                HEAP[${e.get(`Y`)} + elem_offset + 1u + i] = 0u;
            } else {
                // Positive -> Keep unchanged
                HEAP[${e.get(`Y`)} + elem_offset + 1u + i] = val;
            }
        }
        workgroupBarrier();
    }
`}},Lt=class extends Pt{constructor(){super(`PbaAlgebraicSoftmax`),this.is_intra_op_parallel=!0,this.is_intra_op_parallel=!0}getResources(e){let t=e.seqLength||1;return{bindings:[this.createPbaBinding(`X`,`input`,t),this.createPbaBinding(`Denominator`,`output`,1)],uniforms:[{name:`seqLength`,dataType:`u32`}],workgroup_vars:[{name:`accum_pos`,type:`array<u32, 257>`},{name:`accum_neg`,type:`array<u32, 257>`}],libs:[]}}getExecutionWGSL(e){return`
    let L = ${e.get(`seqLength`)};
    
    // Clear accumulators
    for (var i = thread_idx; i <= 256u; i = i + 1u) {
        accum_pos[i] = 0u;
        accum_neg[i] = 0u;
    }
    workgroupBarrier();
    
    // Aggregate all scores across the sequence length L
    for (var j = 0u; j < L; j = j + 1u) {
        let offset = j * 257u;
        
        // Read sign of the j-th score
        var sign: u32;
        if (thread_idx == 0u) {
            sign = HEAP[${e.get(`X`)} + offset];
        }
        // Sync to share sign? Wait, we can just read it per thread.
        sign = HEAP[${e.get(`X`)} + offset];
        
        for (var i = thread_idx + 1u; i <= 256u; i = i + 256u) {
            let val = HEAP[${e.get(`X`)} + offset + i];
            if (sign == 1u) {
                // Positively signed score
                // Note: We need atomics if multiple threads write to the same bin, 
                // but here thread_idx maps directly to bin i, so no atomics needed!
                accum_pos[i] = accum_pos[i] + val;
            } else {
                // Negatively signed score
                accum_neg[i] = accum_neg[i] + val;
            }
        }
    }
    workgroupBarrier();
    
    // Subtract accum_neg from accum_pos to get the global Denominator
    // For now, we assume Universal Orchestrator handles signed accumulation or subtraction directly.
    // If not, we will call a subduction/subtraction macro first.
    // pba_subtract_and_reduce(&accum_pos, &accum_neg, HEAP, ${e.get(`Denominator`)}, thread_idx);
`}},Rt=class extends Pt{constructor(){super(`PbaZeckendorfDiv`),this.is_intra_op_parallel=!0,this.is_intra_op_parallel=!0}getResources(e){let t=e.numElements||1;return{bindings:[this.createPbaBinding(`Numerator`,`input`,t),this.createPbaBinding(`Denominator`,`input`,1),this.createPbaBinding(`Quotient`,`output`,t)],uniforms:[{name:`numElements`,dataType:`u32`}],workgroup_vars:[{name:`temp_rem`,type:`array<u32, 257>`},{name:`temp_quot`,type:`array<u32, 257>`}],libs:[]}}getExecutionWGSL(e){return`
    let total_elements = ${e.get(`numElements`)};
    
    // Each workgroup handles one numerator element
    let elem_idx = workgroup_id.x;
    if (elem_idx >= total_elements) { return; }
    
    let num_offset = elem_idx * 257u;
    let denom_offset = 0u; // scalar denominator
    let quot_offset = elem_idx * 257u;
    
    // Clear temp arrays
    for (var i = thread_idx; i <= 256u; i = i + 1u) {
        temp_rem[i] = HEAP[${e.get(`Numerator`)} + num_offset + i];
        temp_quot[i] = 0u;
    }
    workgroupBarrier();
    
    // Zeckendorf Division loop
    // 1. Find Max Root of Denominator (X)
    // 2. Loop: Find Max Root of Remainder (Y)
    // 3. If Y < X, break
    // 4. Estimate W = (X==1) ? Y : Y - X + 2
    // 5. Multiply W * Denom and subtract from Remainder
    // 6. If result is positive, keep W in Quotient, update Remainder, else decrement W.
    // 
    // This logic relies on a specialized division macro 'pba_zeckendorf_div'
    // pba_zeckendorf_div(
    //     &temp_rem, 
    //     HEAP, ${e.get(`Denominator`)}, 
    //     &temp_quot, 
    //     thread_idx
    // );
    
    // Finally write temp_quot to Quotient HEAP
    // for (var i = thread_idx; i <= 256u; i = i + 1u) {
    //     HEAP[${e.get(`Quotient`)} + quot_offset + i] = temp_quot[i];
    // }
`}},zt=class extends R{constructor(){super(`pba_zeckendorf_lookahead`),this.is_intra_op_parallel=!0}getResources(e={}){let t=e.maxBins||8192,n=e.limbCount||8,r=Math.ceil(t/n);return{bindings:[{name:`input_pba`,type:`storage`,access:`read`,dataType:`array<u32>`,role:`input`,size:r},{name:`pba_out`,type:`storage`,access:`read_write`,dataType:`array<u32>`,role:`output`,size:r}],uniforms:[{name:`scalar_mult`,type:`uniform`,access:`read`,dataType:`u32`,role:`uniform`}]}}getExecutionWGSL(e){let t=e.get(`input_pba`),n=e.get(`pba_out`),r=e.get(`scalar_mult`);return`
    let atomic_offset = ${e.get(`scratch_atomic_ptr`)};
    let bins_offset = ${e.get(`scratch_heap_ptr`)};

    // STAGE 0: Initialization
    for (var i = thread_idx; i < MAX_BINS; i += 256u) {
        atomicStore(&SCRATCH_BUFFER[atomic_offset + i], 0u);
        let val = HEAP[${t} + i];
        // Multiply by scalar and store directly in bins
        HEAP[bins_offset + i] = val * ${r};
    }
    workgroupBarrier();

    // STAGE 1: Scatter & Explosion (Eliminate 2s)
    // 2F_n -> F_{n+1} + F_{n-2}
    // Runs enough times to guarantee complete explosion of overlapping coefficients.
    // For large scalar multipliers, we may need more passes.
    for (var pass_idx = 0u; pass_idx < 256u; pass_idx++) {
        for (var i = thread_idx; i < MAX_BINS; i += 256u) {
            atomicStore(&SCRATCH_BUFFER[atomic_offset + i], 0u);
        }
        workgroupBarrier();
        
        for (var i = thread_idx; i < MAX_BINS; i += 256u) {
            let val = HEAP[bins_offset + i];
            let half = val / 2u;
            let rem = val % 2u;
            
            atomicAdd(&SCRATCH_BUFFER[atomic_offset + i], rem);
            if (half > 0u) {
                if (i + 1u < MAX_BINS) { 
                    atomicAdd(&SCRATCH_BUFFER[atomic_offset + i + 1u], half); 
                }
                if (i >= 2u) { 
                    atomicAdd(&SCRATCH_BUFFER[atomic_offset + i - 2u], half); 
                } else if (i == 1u) {
                    atomicAdd(&SCRATCH_BUFFER[atomic_offset + 0u], half);
                }
            }
        }
        workgroupBarrier();
        
        for (var i = thread_idx; i < MAX_BINS; i += 256u) {
            HEAP[bins_offset + i] = atomicLoad(&SCRATCH_BUFFER[atomic_offset + i]);
        }
        workgroupBarrier();
    }

    // STAGE 2: Greedy Zeckendorf Collapse
    if (thread_idx == 0u) {
        var changed = true;
        var max_passes = 256u;
        for (var pass_idx = 0u; pass_idx < max_passes && changed; pass_idx++) {
            changed = false;
            
            // Sweep MSB to LSB
            for (var i = MAX_BINS - 1u; i >= 1u; i--) {
                // Explode 2s
                if (HEAP[bins_offset + i] >= 2u) {
                    let half = HEAP[bins_offset + i] / 2u;
                    HEAP[bins_offset + i] = HEAP[bins_offset + i] % 2u;
                    if (i + 1u < MAX_BINS) { HEAP[bins_offset + i + 1u] += half; }
                    if (i >= 2u) { 
                        HEAP[bins_offset + i - 2u] += half; 
                    } else if (i == 1u) {
                        HEAP[bins_offset + 0u] += half;
                    }
                    changed = true;
                }
                
                // Collapse 1, 1 -> 1, 0, 0
                if (HEAP[bins_offset + i] >= 1u && HEAP[bins_offset + i - 1u] >= 1u) {
                    HEAP[bins_offset + i]--;
                    HEAP[bins_offset + i - 1u]--;
                    if (i + 1u < MAX_BINS) {
                        HEAP[bins_offset + i + 1u]++;
                    }
                    changed = true;
                }
            }
            // Also check Bin 0 for 2s
            if (HEAP[bins_offset + 0u] >= 2u) {
                let half = HEAP[bins_offset + 0u] / 2u;
                HEAP[bins_offset + 0u] = HEAP[bins_offset + 0u] % 2u;
                HEAP[bins_offset + 1u] += half;
                changed = true;
            }
        }
    }
    workgroupBarrier();

    // STAGE 3: Final Output
    for (var i = thread_idx; i < MAX_BINS; i += 256u) {
        HEAP[${n} + i] = HEAP[bins_offset + i];
    }
`}},Bt=class extends R{constructor(){super(`golden_dirty_to_mwn`)}getResources(e={}){let t=e.maxBins||1024,n=e.limbCount||32;return{bindings:[{name:`input_pba`,type:`storage`,access:`read`,dataType:`array<u32>`,role:`input`,size:Math.ceil(t/n)},{name:`output_mwn`,type:`storage`,access:`read_write`,dataType:`array<u32>`,role:`output`,size:1}],libs:[`mwn_double_multiply.wgsl`,`mwn_multiply.wgsl`,`mwn_add_struct.wgsl`]}}getExecutionWGSL(e){return`
    if (thread_idx == 0u) {
        var mwn_acc: MWN;
        for (var l = 0u; l < LIMB_COUNT; l++) { mwn_acc.limbs[l] = 0u; }

        var f_n2: MWN; for (var l = 0u; l < LIMB_COUNT; l++) { f_n2.limbs[l] = 0u; }
        var f_n1: MWN; for (var l = 0u; l < LIMB_COUNT; l++) { f_n1.limbs[l] = 0u; }
        f_n2.limbs[0] = 1u; // F_2 = 1
        f_n1.limbs[0] = 2u; // F_3 = 2

        for (var i = 0u; i < MAX_BINS; i++) {
            var current_fib: MWN;
            if (i == 0u) { current_fib = f_n2; }
            else if (i == 1u) { current_fib = f_n1; }
            else {
                current_fib = mwn_add_struct(f_n1, f_n2);
                f_n2 = f_n1;
                f_n1 = current_fib;
            }

            let coeff = HEAP[${e.get(`input_pba`)} + i];
            if (coeff > 0u) {
                var term: MWN;
                for (var l = 0u; l < LIMB_COUNT; l++) { term.limbs[l] = 0u; }
                term.limbs[0] = coeff;
                let prod = mwn_multiply(current_fib, term);
                mwn_acc = mwn_add_struct(mwn_acc, prod);
            }
        }

        for (var l = 0u; l < LIMB_COUNT; l++) {
            HEAP[${e.get(`output_mwn`)} + l] = mwn_acc.limbs[l];
        }
    }
`}},Vt=class extends R{constructor(){super(`base2_dirty_to_mwn`)}getResources(e={}){let t=e.maxBins||1024,n=e.limbCount||32;return{bindings:[{name:`input_pba`,type:`storage`,access:`read`,dataType:`array<u32>`,role:`input`,size:Math.ceil(t/n)},{name:`output_mwn`,type:`storage`,access:`read_write`,dataType:`array<u32>`,role:`output`,size:1}],libs:[`mwn_double_multiply.wgsl`,`mwn_multiply.wgsl`,`mwn_add_struct.wgsl`]}}getExecutionWGSL(e){return`
    if (thread_idx == 0u) {
        var mwn_acc: MWN;
        for (var l = 0u; l < LIMB_COUNT; l++) { mwn_acc.limbs[l] = 0u; }

        for (var i = 0u; i < MAX_BINS; i++) {
            var current_pow2: MWN;
            for (var l = 0u; l < LIMB_COUNT; l++) { current_pow2.limbs[l] = 0u; }
            let limb_idx = i / 32u;
            let bit_idx = i % 32u;
            if (limb_idx < LIMB_COUNT) {
                current_pow2.limbs[limb_idx] = 1u << bit_idx;
            }

            let coeff = HEAP[${e.get(`input_pba`)} + i];
            if (coeff > 0u) {
                var term: MWN;
                for (var l = 0u; l < LIMB_COUNT; l++) { term.limbs[l] = 0u; }
                term.limbs[0] = coeff;
                let prod = mwn_multiply(current_pow2, term);
                mwn_acc = mwn_add_struct(mwn_acc, prod);
            }
        }

        for (var l = 0u; l < LIMB_COUNT; l++) {
            HEAP[${e.get(`output_mwn`)} + l] = mwn_acc.limbs[l];
        }
    }
`}},Ht=class extends R{constructor(){super(`dirty_pba_log2`)}getResources(){let e=1024;return{inputs:{pba_in:{type:`pba`,size:e}},outputs:{msb_out:{type:`u32`}},uniforms:{},workgroup_vars:[{name:`local_pba`,dataType:`array<atomic<u32>, ${e}>`}]}}getExecutionWGSL(e){let t=e.get(`pba_in`),n=e.get(`msb_out`),r=e.get(`local_pba`),i=this.getResources().inputs.pba_in.size;return`
            let pba_offset = workgroup_id.x * ${i}u;

            // 1. Load the input PBA into workgroup memory
            for (var i = local_id.x; i < ${i}u; i = i + 256u) {
                atomicStore(&${r}[i], atomicLoad(&${t}[pba_offset + i]));
            }
            workgroupBarrier();

            // 2. Iterative Subduction
            for (var p: u32 = 0u; p < ${i}u; p = p + 1u) {
                if (local_id.x < ${i/2}u) {
                    let i = local_id.x * 2u;
                    let val = atomicLoad(&${r}[i]);
                    let carry = val >> 1u;
                    if (carry > 0u) {
                        atomicStore(&${r}[i], val - (carry * 2u));
                        atomicAdd(&${r}[i + 1u], carry);
                    }
                }
                workgroupBarrier();
                if (local_id.x < ${i/2}u) {
                    let i = local_id.x * 2u + 1u;
                    if (i + 1u < ${i}u) {
                        let val = atomicLoad(&${r}[i]);
                        let carry = val >> 1u;
                        if (carry > 0u) {
                            atomicStore(&${r}[i], val - (carry * 2u));
                            atomicAdd(&${r}[i + 1u], carry);
                        }
                    }
                }
                workgroupBarrier();
            }

            // 3. Find and store the final MSB
            atomicStore(&${n}[workgroup_id.x], 0u);
            workgroupBarrier();
            for (var i = local_id.x; i < ${i}u; i = i + 256u) {
                if (atomicLoad(&${r}[i]) > 0u) {
                    atomicMax(&${n}[workgroup_id.x], i);
                }
            }
        `}},Ut=class extends R{constructor(){super(`pba_add`),this.is_intra_op_parallel=!0}getPbaSize(e={}){return e.maxBins||1024}getResources(e={}){let t=e.maxBins||1024,n=e.limbCount||64,r=Math.ceil(t/n);return{bindings:[{name:`pba_a_in`,type:`storage`,access:`read`,dataType:`array<u32>`,role:`input`,size:r},{name:`pba_b_in`,type:`storage`,access:`read`,dataType:`array<u32>`,role:`input`,size:r},{name:`pba_sum_out`,type:`storage`,access:`read_write`,dataType:`array<u32>`,role:`output`,size:r}],workgroup_vars:[]}}getExecutionWGSL(e,t={}){let n=e.get(`pba_a_in`),r=e.get(`pba_b_in`),i=e.get(`pba_sum_out`);return`
            for (var i = local_id.x; i < ${this.getPbaSize(t)}u; i = i + 256u) {
                let index = i;
                let val_a = HEAP[${n} + index];
                let val_b = HEAP[${r} + index];
                HEAP[${i} + index] = val_a + val_b;
            }
        `}},Wt=class extends R{constructor(){super(`pba_multiply`),this.is_intra_op_parallel=!0}getPbaSize(e={}){return e.maxBins||1024}getResources(e={}){let t=e.maxBins||1024,n=e.limbCount||64,r=Math.ceil(t/n),i=this.getPbaSize(e);return{bindings:[{name:`pba_a_in`,type:`storage`,access:`read`,dataType:`array<u32>`,role:`input`,size:r},{name:`pba_b_in`,type:`storage`,access:`read`,dataType:`array<u32>`,role:`input`,size:r},{name:`pba_prod_out`,type:`storage`,access:`read_write`,dataType:`array<u32>`,role:`output`,size:r}],workgroup_vars:[{name:`wg_pba_a`,type:`array<u32, ${i}>`},{name:`wg_pba_b`,type:`array<u32, ${i}>`},{name:`wg_pba_prod`,type:`array<atomic<u32>, ${i}>`}]}}getExecutionWGSL(e,t={}){let n=e.get(`pba_a_in`),r=e.get(`pba_b_in`),i=e.get(`pba_prod_out`),a=this.getPbaSize(t);return`
            // Zero out the output buffer for this job
            for (var i = local_id.x; i < ${a}u; i = i + 256u) {
                let index = i;
                atomicStore(&wg_pba_prod[index], 0u);
            }
            workgroupBarrier();

            // Each thread calculates a portion of the convolution.
            // This is a naive O(n^2) multiplication. A more advanced implementation
            // would use NTT/FFT for faster convolution.
            for (var i = local_id.x; i < ${a}u; i = i + 256u) {
                let index = i;
                wg_pba_a[index] = HEAP[${n} + index];
                wg_pba_b[index] = HEAP[${r} + index];
            }
            workgroupBarrier();

            for (var i = local_id.x; i < ${a}u; i = i + 256u) {
                let coeff_a = wg_pba_a[i];
                if (coeff_a > 0u) {
                    for (var j: u32 = 0u; j < ${a}u; j = j + 1u) {
                        let coeff_b = wg_pba_b[j];
                        if (coeff_b > 0u) {
                            let output_bin = i + j;
                            if (output_bin < ${a}u) {
                                let product = coeff_a * coeff_b;
                                atomicAdd(&wg_pba_prod[output_bin], product);
                            }
                        }
                    }
                }
            }
            workgroupBarrier();
            
            // Write back to HEAP
            for (var i = local_id.x; i < ${a}u; i = i + 256u) {
                let index = i;
                HEAP[${i} + index] = atomicLoad(&wg_pba_prod[index]);
            }
        `}},Gt=class extends R{constructor(){super(`lucas_multiply_pipeline`),this.is_intra_op_parallel=!0}getResources(e={}){let t=e.maxBins||1024,n=e.limbCount||Math.ceil(t/32);return{bindings:[{name:`input_a`,type:`storage`,access:`read`,dataType:`array<u32>`,role:`input`,size:n},{name:`input_b`,type:`storage`,access:`read`,dataType:`array<u32>`,role:`input`,size:n},{name:`output_acc`,type:`storage`,access:`read_write`,dataType:`array<u32>`,role:`output`,size:n}],uniforms:[{name:`maxBins`,type:`uniform`,access:`read`,dataType:`u32`,role:`uniform`}],workgroup_vars:[{name:`wg_digit_count`,type:`u32`}]}}getExecutionWGSL(e,t={}){let n=e.get(`input_a`),r=e.get(`input_b`),i=e.get(`output_acc`),a=e.get(`maxBins`),o=e.get(`scratch_atomic_ptr`),s=e.get(`scratch_heap_ptr`);return`
    let MAX_BINS = ${a};
    let a_offset = ${s};
    let b_offset = ${s} + MAX_BINS;
    let acc_offset = ${s} + MAX_BINS * 2u;
    let digits_offset = ${s} + MAX_BINS * 3u;
    let atomic_offset = ${o};

    let atomic_b_offset = atomic_offset + 10u;
    let atomic_a_offset = atomic_offset + MAX_BINS + 10u;
    let atomic_acc_offset = atomic_offset + MAX_BINS * 2u + 10u;
    let atomic_cand_offset = atomic_offset + MAX_BINS * 3u + 10u;
    let atomic_cand_neg_offset = atomic_offset + MAX_BINS * 4u + 10u;

    // Initialize arrays (Parallel unpack)
    for (var i = thread_idx; i < MAX_BINS; i += 256u) {
        let limb_idx = i / 32u;
        var word_a = 0u;
        var word_b = 0u;
        if (limb_idx < LIMB_COUNT) {
            word_a = HEAP[${n} + limb_idx];
            word_b = HEAP[${r} + limb_idx];
        }

        atomicStore(&SCRATCH_BUFFER[atomic_a_offset + i], (word_a >> (i % 32u)) & 1u);
        atomicStore(&SCRATCH_BUFFER[atomic_b_offset + i], (word_b >> (i % 32u)) & 1u);
        atomicStore(&SCRATCH_BUFFER[atomic_acc_offset + i], 0u);
        atomicStore(&SCRATCH_BUFFER[atomic_cand_offset + i], 0u);
        atomicStore(&SCRATCH_BUFFER[atomic_cand_neg_offset + i], 0u);
    }
    if (thread_idx == 0u) {
        atomicStore(&SCRATCH_BUFFER[atomic_offset], 0u); // digit_count
    }
    workgroupBarrier();

    // PHASE 1: Optimal Greedy Lucas Selection on B (Thread 0)
    // Decomposes B into a sparse sequence of maximal Lucas powers: B = sum L_{k_j}
    if (thread_idx == 0u) {
        var digit_count = 0u;
        for (var iter = 0u; iter < 128u; iter++) {
            var maxB = 0u;
            for (var i = MAX_BINS - 1u; i >= 1u; i--) {
                if (atomicLoad(&SCRATCH_BUFFER[atomic_b_offset + i]) >= 1u) {
                    maxB = i;
                    break;
                }
            }
            if (maxB == 0u) { break; }

            // Theorem: In canonical Zeckendorf representation with MSB m:
            // If bit (m-2) is set -> Largest Lucas number <= B is L_{m-1}
            // If bit (m-2) is 0   -> Largest Lucas number <= B is L_{m-2}
            var k = 1u;
            if (maxB >= 4u) {
                let has_m_minus_2 = (atomicLoad(&SCRATCH_BUFFER[atomic_b_offset + maxB - 2u]) >= 1u);
                if (has_m_minus_2) {
                    k = maxB - 1u;
                } else {
                    k = maxB - 2u;
                }
            } else if (maxB == 3u) {
                k = 1u;
            } else {
                k = 1u;
            }

            // Generate L_k roots into atomic_cand_offset
            for (var i = 0u; i < MAX_BINS; i++) {
                atomicStore(&SCRATCH_BUFFER[atomic_cand_offset + i], 0u);
            }
            if (k == 1u) {
                atomicStore(&SCRATCH_BUFFER[atomic_cand_offset + 2u], 1u);
            } else {
                if (k + 1u < MAX_BINS) { atomicStore(&SCRATCH_BUFFER[atomic_cand_offset + k + 1u], 1u); }
                if (k >= 1u && k - 1u >= 1u) { atomicStore(&SCRATCH_BUFFER[atomic_cand_offset + k - 1u], 1u); }
            }

            // Subtract L_k from B: Step 1 (Cancel direct matches)
            for (var i = 1u; i < MAX_BINS; i++) {
                let cv = atomicLoad(&SCRATCH_BUFFER[atomic_cand_offset + i]);
                if (cv >= 1u) {
                    let bv = atomicLoad(&SCRATCH_BUFFER[atomic_b_offset + i]);
                    let shared_val = min(cv, bv);
                    if (shared_val >= 1u) {
                        atomicSub(&SCRATCH_BUFFER[atomic_cand_offset + i], shared_val);
                        atomicSub(&SCRATCH_BUFFER[atomic_b_offset + i], shared_val);
                    }
                }
            }

            // Step 2: Borrow splits to eliminate remaining L_k
            for (var sub_iter = 0u; sub_iter < 256u; sub_iter++) {
                var maxC = 0u;
                for (var i = MAX_BINS - 1u; i >= 1u; i--) {
                    if (atomicLoad(&SCRATCH_BUFFER[atomic_cand_offset + i]) >= 1u) {
                        maxC = i;
                        break;
                    }
                }
                if (maxC == 0u) { break; }

                var borrow_j = 0u;
                for (var j = maxC + 1u; j < MAX_BINS; j++) {
                    if (atomicLoad(&SCRATCH_BUFFER[atomic_b_offset + j]) >= 1u) {
                        borrow_j = j;
                        break;
                    }
                }
                if (borrow_j == 0u) { break; }

                atomicSub(&SCRATCH_BUFFER[atomic_b_offset + borrow_j], 1u);
                atomicAdd(&SCRATCH_BUFFER[atomic_b_offset + borrow_j - 1u], 1u);
                if (borrow_j >= 3u) {
                    atomicAdd(&SCRATCH_BUFFER[atomic_b_offset + borrow_j - 2u], 1u);
                }

                let cv = atomicLoad(&SCRATCH_BUFFER[atomic_cand_offset + maxC]);
                let bv = atomicLoad(&SCRATCH_BUFFER[atomic_b_offset + maxC]);
                let shared_val = min(cv, bv);
                if (shared_val >= 1u) {
                    atomicSub(&SCRATCH_BUFFER[atomic_cand_offset + maxC], shared_val);
                    atomicSub(&SCRATCH_BUFFER[atomic_b_offset + maxC], shared_val);
                }
            }

            // Greedy collapse B
            for (var r_pass = 0u; r_pass < 32u; r_pass++) {
                var bChanged = false;
                for (var i = MAX_BINS - 1u; i >= 1u; i--) {
                    let v = atomicLoad(&SCRATCH_BUFFER[atomic_b_offset + i]);
                    if (v >= 2u) {
                        let pairs = v / 2u;
                        atomicSub(&SCRATCH_BUFFER[atomic_b_offset + i], pairs * 2u);
                        if (i == 1u || i == 2u) {
                            if (3u < MAX_BINS) { atomicAdd(&SCRATCH_BUFFER[atomic_b_offset + 3u], pairs); }
                        } else {
                            if (i + 1u < MAX_BINS) { atomicAdd(&SCRATCH_BUFFER[atomic_b_offset + i + 1u], pairs); }
                            if (i >= 3u) { atomicAdd(&SCRATCH_BUFFER[atomic_b_offset + i - 2u], pairs); }
                        }
                        bChanged = true;
                    }
                    let v_new = atomicLoad(&SCRATCH_BUFFER[atomic_b_offset + i]);
                    let v_m1 = atomicLoad(&SCRATCH_BUFFER[atomic_b_offset + i - 1u]);
                    if (v_new >= 1u && v_m1 >= 1u) {
                        atomicSub(&SCRATCH_BUFFER[atomic_b_offset + i], 1u);
                        atomicSub(&SCRATCH_BUFFER[atomic_b_offset + i - 1u], 1u);
                        if (i + 1u < MAX_BINS) { atomicAdd(&SCRATCH_BUFFER[atomic_b_offset + i + 1u], 1u); }
                        bChanged = true;
                    }
                }
                if (!bChanged) { break; }
            }
            if (atomicLoad(&SCRATCH_BUFFER[atomic_b_offset + 1u]) >= 1u && atomicLoad(&SCRATCH_BUFFER[atomic_b_offset + 2u]) == 0u) {
                atomicStore(&SCRATCH_BUFFER[atomic_b_offset + 2u], atomicLoad(&SCRATCH_BUFFER[atomic_b_offset + 1u]));
                atomicStore(&SCRATCH_BUFFER[atomic_b_offset + 1u], 0u);
            }

            HEAP[digits_offset + digit_count] = k;
            digit_count++;
        }
        atomicStore(&SCRATCH_BUFFER[atomic_offset], digit_count);
    }
    workgroupBarrier();

    // PHASE 2: Apply Lucas Butterfly Shifts (A (x) L_k)
    if (thread_idx == 0u) {
        wg_digit_count = atomicLoad(&SCRATCH_BUFFER[atomic_offset]);
    }
    workgroupBarrier();
    let digit_count = workgroupUniformLoad(&wg_digit_count);

    for (var d = 0u; d < 128u; d++) {
        if (d >= digit_count) { break; }
        let k = HEAP[digits_offset + d];

        if (thread_idx == 0u) {
            for (var i = 0u; i < MAX_BINS; i++) {
                atomicStore(&SCRATCH_BUFFER[atomic_cand_offset + i], 0u);
                atomicStore(&SCRATCH_BUFFER[atomic_cand_neg_offset + i], 0u);
            }

            let isOdd = (k % 2u != 0u);
            for (var r = 1u; r < MAX_BINS; r++) {
                let count = atomicLoad(&SCRATCH_BUFFER[atomic_a_offset + r]);
                if (count >= 1u) {
                    if (r + k < MAX_BINS) {
                        atomicAdd(&SCRATCH_BUFFER[atomic_cand_offset + r + k], count);
                    }
                    if (r > k) {
                        let lower = r - k;
                        if (isOdd) {
                            atomicAdd(&SCRATCH_BUFFER[atomic_cand_neg_offset + lower], count);
                        } else {
                            atomicAdd(&SCRATCH_BUFFER[atomic_cand_offset + lower], count);
                        }
                    } else if (r < k) {
                        let m = k - r;
                        let sign = ((k + m + 1u) % 2u == 0u);
                        if (sign) {
                            atomicAdd(&SCRATCH_BUFFER[atomic_cand_offset + m], count);
                        } else {
                            atomicAdd(&SCRATCH_BUFFER[atomic_cand_neg_offset + m], count);
                        }
                    }
                }
            }

            // Direct cancel matches between cand and cand_neg
            for (var i = 1u; i < MAX_BINS; i++) {
                let nv = atomicLoad(&SCRATCH_BUFFER[atomic_cand_neg_offset + i]);
                if (nv >= 1u) {
                    let cv = atomicLoad(&SCRATCH_BUFFER[atomic_cand_offset + i]);
                    let shared_val = min(nv, cv);
                    if (shared_val >= 1u) {
                        atomicSub(&SCRATCH_BUFFER[atomic_cand_neg_offset + i], shared_val);
                        atomicSub(&SCRATCH_BUFFER[atomic_cand_offset + i], shared_val);
                    }
                }
            }

            // Borrow split to eliminate any remaining cand_neg
            for (var sub_iter = 0u; sub_iter < 256u; sub_iter++) {
                var maxNeg = 0u;
                for (var i = MAX_BINS - 1u; i >= 1u; i--) {
                    if (atomicLoad(&SCRATCH_BUFFER[atomic_cand_neg_offset + i]) >= 1u) {
                        maxNeg = i;
                        break;
                    }
                }
                if (maxNeg == 0u) { break; }

                var borrow_j = 0u;
                for (var j = maxNeg + 1u; j < MAX_BINS; j++) {
                    if (atomicLoad(&SCRATCH_BUFFER[atomic_cand_offset + j]) >= 1u) {
                        borrow_j = j;
                        break;
                    }
                }
                if (borrow_j == 0u) { break; }

                atomicSub(&SCRATCH_BUFFER[atomic_cand_offset + borrow_j], 1u);
                atomicAdd(&SCRATCH_BUFFER[atomic_cand_offset + borrow_j - 1u], 1u);
                if (borrow_j >= 3u) {
                    atomicAdd(&SCRATCH_BUFFER[atomic_cand_offset + borrow_j - 2u], 1u);
                }

                let nv = atomicLoad(&SCRATCH_BUFFER[atomic_cand_neg_offset + maxNeg]);
                let cv = atomicLoad(&SCRATCH_BUFFER[atomic_cand_offset + maxNeg]);
                let shared_val = min(nv, cv);
                if (shared_val >= 1u) {
                    atomicSub(&SCRATCH_BUFFER[atomic_cand_neg_offset + maxNeg], shared_val);
                    atomicSub(&SCRATCH_BUFFER[atomic_cand_offset + maxNeg], shared_val);
                }
            }
        }
        workgroupBarrier();

        // Parallel accumulate candidate into accumulator
        for (var i = thread_idx; i < MAX_BINS; i += 256u) {
            let cv = atomicLoad(&SCRATCH_BUFFER[atomic_cand_offset + i]);
            if (cv >= 1u) {
                atomicAdd(&SCRATCH_BUFFER[atomic_acc_offset + i], cv);
            }
        }
        workgroupBarrier();
    }

    // PHASE 3: 3-Phase Metronome Parallel Greedy Collapse on Accumulator
    for (var iter_pass = 0u; iter_pass < 384u; iter_pass++) {
        let phase = iter_pass % 3u;
        for (var i = thread_idx; i < MAX_BINS; i += 256u) {
            if (i % 3u == phase && i >= 1u) {
                let v_i = atomicLoad(&SCRATCH_BUFFER[atomic_acc_offset + i]);
                if (v_i >= 2u) {
                    let pairs = v_i / 2u;
                    atomicSub(&SCRATCH_BUFFER[atomic_acc_offset + i], pairs * 2u);
                    if (i == 1u || i == 2u) {
                        if (3u < MAX_BINS) { atomicAdd(&SCRATCH_BUFFER[atomic_acc_offset + 3u], pairs); }
                    } else {
                        if (i + 1u < MAX_BINS) { atomicAdd(&SCRATCH_BUFFER[atomic_acc_offset + i + 1u], pairs); }
                        if (i >= 3u) { atomicAdd(&SCRATCH_BUFFER[atomic_acc_offset + i - 2u], pairs); }
                    }
                } else {
                    let v_im1 = atomicLoad(&SCRATCH_BUFFER[atomic_acc_offset + i - 1u]);
                    if (v_i >= 1u && v_im1 >= 1u) {
                        atomicSub(&SCRATCH_BUFFER[atomic_acc_offset + i], 1u);
                        atomicSub(&SCRATCH_BUFFER[atomic_acc_offset + i - 1u], 1u);
                        if (i + 1u < MAX_BINS) { atomicAdd(&SCRATCH_BUFFER[atomic_acc_offset + i + 1u], 1u); }
                    }
                }
            }
        }
        workgroupBarrier();
    }

    if (thread_idx == 0u) {
        if (atomicLoad(&SCRATCH_BUFFER[atomic_acc_offset + 1u]) >= 1u && atomicLoad(&SCRATCH_BUFFER[atomic_acc_offset + 2u]) == 0u) {
            atomicStore(&SCRATCH_BUFFER[atomic_acc_offset + 2u], atomicLoad(&SCRATCH_BUFFER[atomic_acc_offset + 1u]));
            atomicStore(&SCRATCH_BUFFER[atomic_acc_offset + 1u], 0u);
        }
    }
    workgroupBarrier();

    // Parallel Pack Accumulator to output_acc
    for (var w = thread_idx; w < LIMB_COUNT; w += 256u) {
        var packed_word = 0u;
        for (var b = 0u; b < 32u; b++) {
            let bin_idx = w * 32u + b;
            if (bin_idx < MAX_BINS) {
                if (atomicLoad(&SCRATCH_BUFFER[atomic_acc_offset + bin_idx]) >= 1u) {
                    packed_word |= (1u << b);
                }
            }
        }
        HEAP[${i} + w] = packed_word;
    }
    workgroupBarrier();
`}},Kt=class extends R{constructor(){super(`lucas_divide_pipeline`),this.is_intra_op_parallel=!0}getResources(e={}){let t=e.maxBins||1024,n=e.limbCount||Math.ceil(t/32);return{bindings:[{name:`input_a`,type:`storage`,access:`read`,dataType:`array<u32>`,role:`input`,size:n},{name:`input_b`,type:`storage`,access:`read`,dataType:`array<u32>`,role:`input`,size:n},{name:`output_acc`,type:`storage`,access:`read_write`,dataType:`array<u32>`,role:`output`,size:n}],uniforms:[{name:`maxBins`,type:`uniform`,access:`read`,dataType:`u32`,role:`uniform`}],workgroup_vars:[{name:`wg_done`,type:`u32`}]}}getExecutionWGSL(e,t={}){let n=e.get(`input_a`),r=e.get(`input_b`),i=e.get(`output_acc`),a=e.get(`maxBins`),o=e.get(`scratch_atomic_ptr`),s=e.get(`scratch_heap_ptr`);return`
    let MAX_BINS = ${a};
    let r_offset = ${s};
    let d_offset = ${s} + MAX_BINS;
    let q_offset = ${s} + MAX_BINS * 2u;
    let cand_offset = ${s} + MAX_BINS * 3u;
    let temp_offset = ${s} + MAX_BINS * 4u;
    let atomic_offset = ${o};

    let atomic_r_offset = atomic_offset + 10u;
    let atomic_d_offset = atomic_offset + MAX_BINS + 10u;
    let atomic_q_offset = atomic_offset + MAX_BINS * 2u + 10u;
    let atomic_cand_offset = atomic_offset + MAX_BINS * 3u + 10u;
    let atomic_cand_neg_offset = atomic_offset + MAX_BINS * 4u + 10u;

    // Initialize arrays (Parallel unpack)
    for (var i = thread_idx; i < MAX_BINS; i += 256u) {
        let limb_idx = i / 32u;
        var word_a = 0u;
        var word_b = 0u;
        if (limb_idx < LIMB_COUNT) {
            word_a = HEAP[${n} + limb_idx];
            word_b = HEAP[${r} + limb_idx];
        }
        
        HEAP[r_offset + i] = (word_a >> (i % 32u)) & 1u;
        HEAP[d_offset + i] = (word_b >> (i % 32u)) & 1u;
        HEAP[q_offset + i] = 0u;
        HEAP[cand_offset + i] = 0u;

        atomicStore(&SCRATCH_BUFFER[atomic_r_offset + i], (word_a >> (i % 32u)) & 1u);
        atomicStore(&SCRATCH_BUFFER[atomic_d_offset + i], (word_b >> (i % 32u)) & 1u);
        atomicStore(&SCRATCH_BUFFER[atomic_q_offset + i], 0u);
        atomicStore(&SCRATCH_BUFFER[atomic_cand_offset + i], 0u);
        atomicStore(&SCRATCH_BUFFER[atomic_cand_neg_offset + i], 0u);
    }
    workgroupBarrier();

    // Core Division Loop on Thread 0 (Butterfly Shift-and-Subtract)
    if (thread_idx == 0u) {
        var maxA = 0u;
        for (var i = MAX_BINS - 1u; i >= 1u; i--) {
            if (atomicLoad(&SCRATCH_BUFFER[atomic_d_offset + i]) >= 1u) {
                maxA = i;
                break;
            }
        }

        if (maxA > 0u) {
            for (var iter = 0u; iter < 512u; iter++) {
                var maxR = 0u;
                for (var i = MAX_BINS - 1u; i >= 1u; i--) {
                    if (atomicLoad(&SCRATCH_BUFFER[atomic_r_offset + i]) >= 1u) {
                        maxR = i;
                        break;
                    }
                }

                if (maxR < maxA || maxR == 0u) { break; }

                var k = 1u;
                if (maxR >= maxA) {
                    k = maxR - maxA + 1u;
                }

                var found = false;
                for (var testK = k; testK >= 1u; testK--) {
                    // Generate Candidate: Cand = Divisor * L_{testK}
                    for (var i = 0u; i < MAX_BINS; i++) {
                        atomicStore(&SCRATCH_BUFFER[atomic_cand_offset + i], 0u);
                        atomicStore(&SCRATCH_BUFFER[atomic_cand_neg_offset + i], 0u);
                    }

                    let isOdd = (testK % 2u != 0u);
                    for (var r = 1u; r < MAX_BINS; r++) {
                        let count = atomicLoad(&SCRATCH_BUFFER[atomic_d_offset + r]);
                        if (count >= 1u) {
                            if (r + testK < MAX_BINS) {
                                atomicAdd(&SCRATCH_BUFFER[atomic_cand_offset + r + testK], count);
                            }
                            if (r > testK) {
                                let lower = r - testK;
                                if (isOdd) {
                                    atomicAdd(&SCRATCH_BUFFER[atomic_cand_neg_offset + lower], count);
                                } else {
                                    atomicAdd(&SCRATCH_BUFFER[atomic_cand_offset + lower], count);
                                }
                            } else if (r < testK) {
                                let m = testK - r;
                                let sign = ((testK + m + 1u) % 2u == 0u);
                                if (sign) {
                                    atomicAdd(&SCRATCH_BUFFER[atomic_cand_offset + m], count);
                                } else {
                                    atomicAdd(&SCRATCH_BUFFER[atomic_cand_neg_offset + m], count);
                                }
                            }
                        }
                    }

                    // Direct cancel matches between cand and cand_neg
                    for (var i = 1u; i < MAX_BINS; i++) {
                        let nv = atomicLoad(&SCRATCH_BUFFER[atomic_cand_neg_offset + i]);
                        if (nv >= 1u) {
                            let cv = atomicLoad(&SCRATCH_BUFFER[atomic_cand_offset + i]);
                            let shared_val = min(nv, cv);
                            if (shared_val >= 1u) {
                                atomicSub(&SCRATCH_BUFFER[atomic_cand_neg_offset + i], shared_val);
                                atomicSub(&SCRATCH_BUFFER[atomic_cand_offset + i], shared_val);
                            }
                        }
                    }

                    // Borrow split to eliminate any remaining cand_neg
                    for (var sub_iter = 0u; sub_iter < 256u; sub_iter++) {
                        var maxNeg = 0u;
                        for (var i = MAX_BINS - 1u; i >= 1u; i--) {
                            if (atomicLoad(&SCRATCH_BUFFER[atomic_cand_neg_offset + i]) >= 1u) {
                                maxNeg = i;
                                break;
                            }
                        }
                        if (maxNeg == 0u) { break; }

                        var borrow_j = 0u;
                        for (var j = maxNeg + 1u; j < MAX_BINS; j++) {
                            if (atomicLoad(&SCRATCH_BUFFER[atomic_cand_offset + j]) >= 1u) {
                                borrow_j = j;
                                break;
                            }
                        }
                        if (borrow_j == 0u) { break; }

                        atomicSub(&SCRATCH_BUFFER[atomic_cand_offset + borrow_j], 1u);
                        atomicAdd(&SCRATCH_BUFFER[atomic_cand_offset + borrow_j - 1u], 1u);
                        if (borrow_j >= 3u) {
                            atomicAdd(&SCRATCH_BUFFER[atomic_cand_offset + borrow_j - 2u], 1u);
                        }

                        let nv = atomicLoad(&SCRATCH_BUFFER[atomic_cand_neg_offset + maxNeg]);
                        let cv = atomicLoad(&SCRATCH_BUFFER[atomic_cand_offset + maxNeg]);
                        let shared_val = min(nv, cv);
                        if (shared_val >= 1u) {
                            atomicSub(&SCRATCH_BUFFER[atomic_cand_neg_offset + maxNeg], shared_val);
                            atomicSub(&SCRATCH_BUFFER[atomic_cand_offset + maxNeg], shared_val);
                        }
                    }

                    // Greedy collapse candidate
                    for (var c_pass = 0u; c_pass < 32u; c_pass++) {
                        var cChanged = false;
                        for (var i = MAX_BINS - 1u; i >= 1u; i--) {
                            let v = atomicLoad(&SCRATCH_BUFFER[atomic_cand_offset + i]);
                            if (v >= 2u) {
                                let pairs = v / 2u;
                                atomicSub(&SCRATCH_BUFFER[atomic_cand_offset + i], pairs * 2u);
                                if (i == 1u || i == 2u) {
                                    if (3u < MAX_BINS) { atomicAdd(&SCRATCH_BUFFER[atomic_cand_offset + 3u], pairs); }
                                } else {
                                    if (i + 1u < MAX_BINS) { atomicAdd(&SCRATCH_BUFFER[atomic_cand_offset + i + 1u], pairs); }
                                    if (i >= 3u) { atomicAdd(&SCRATCH_BUFFER[atomic_cand_offset + i - 2u], pairs); }
                                }
                                cChanged = true;
                            }
                            let v_new = atomicLoad(&SCRATCH_BUFFER[atomic_cand_offset + i]);
                            let v_m1 = atomicLoad(&SCRATCH_BUFFER[atomic_cand_offset + i - 1u]);
                            if (v_new >= 1u && v_m1 >= 1u) {
                                atomicSub(&SCRATCH_BUFFER[atomic_cand_offset + i], 1u);
                                atomicSub(&SCRATCH_BUFFER[atomic_cand_offset + i - 1u], 1u);
                                if (i + 1u < MAX_BINS) { atomicAdd(&SCRATCH_BUFFER[atomic_cand_offset + i + 1u], 1u); }
                                cChanged = true;
                            }
                        }
                        if (!cChanged) { break; }
                    }

                    if (atomicLoad(&SCRATCH_BUFFER[atomic_cand_offset + 1u]) >= 1u && atomicLoad(&SCRATCH_BUFFER[atomic_cand_offset + 2u]) == 0u) {
                        atomicStore(&SCRATCH_BUFFER[atomic_cand_offset + 2u], atomicLoad(&SCRATCH_BUFFER[atomic_cand_offset + 1u]));
                        atomicStore(&SCRATCH_BUFFER[atomic_cand_offset + 1u], 0u);
                    }

                    // Check Cand <= R (Lexicographical Zeckendorf comparison)
                    var candLeqR = true;
                    var maxCand = 0u;
                    for (var i = MAX_BINS - 1u; i >= 1u; i--) {
                        if (atomicLoad(&SCRATCH_BUFFER[atomic_cand_offset + i]) >= 1u) {
                            maxCand = i;
                            break;
                        }
                    }

                    if (maxCand > maxR) {
                        candLeqR = false;
                    } else if (maxCand < maxR) {
                        candLeqR = (maxCand > 0u);
                    } else {
                        // maxCand == maxR
                        for (var i = maxR; i >= 1u; i--) {
                            let cv = atomicLoad(&SCRATCH_BUFFER[atomic_cand_offset + i]);
                            let rv = atomicLoad(&SCRATCH_BUFFER[atomic_r_offset + i]);
                            if (cv > rv) {
                                candLeqR = false;
                                break;
                            } else if (cv < rv) {
                                candLeqR = true;
                                break;
                            }
                        }
                    }

                    if (candLeqR && maxCand > 0u) {
                        // Subtract Cand from R: Direct cancel
                        for (var i = 1u; i < MAX_BINS; i++) {
                            let cv = atomicLoad(&SCRATCH_BUFFER[atomic_cand_offset + i]);
                            if (cv >= 1u) {
                                let rv = atomicLoad(&SCRATCH_BUFFER[atomic_r_offset + i]);
                                let shared_val = min(cv, rv);
                                if (shared_val >= 1u) {
                                    atomicSub(&SCRATCH_BUFFER[atomic_cand_offset + i], shared_val);
                                    atomicSub(&SCRATCH_BUFFER[atomic_r_offset + i], shared_val);
                                }
                            }
                        }

                        // Borrow split to eliminate remaining Cand from R
                        for (var sub_iter = 0u; sub_iter < 512u; sub_iter++) {
                            var maxC = 0u;
                            for (var i = MAX_BINS - 1u; i >= 1u; i--) {
                                if (atomicLoad(&SCRATCH_BUFFER[atomic_cand_offset + i]) >= 1u) {
                                    maxC = i;
                                    break;
                                }
                            }
                            if (maxC == 0u) { break; }

                            var borrow_j = 0u;
                            for (var j = maxC + 1u; j < MAX_BINS; j++) {
                                if (atomicLoad(&SCRATCH_BUFFER[atomic_r_offset + j]) >= 1u) {
                                    borrow_j = j;
                                    break;
                                }
                            }
                            if (borrow_j == 0u) { break; }

                            atomicSub(&SCRATCH_BUFFER[atomic_r_offset + borrow_j], 1u);
                            atomicAdd(&SCRATCH_BUFFER[atomic_r_offset + borrow_j - 1u], 1u);
                            if (borrow_j >= 3u) {
                                atomicAdd(&SCRATCH_BUFFER[atomic_r_offset + borrow_j - 2u], 1u);
                            }

                            let cv = atomicLoad(&SCRATCH_BUFFER[atomic_cand_offset + maxC]);
                            let rv = atomicLoad(&SCRATCH_BUFFER[atomic_r_offset + maxC]);
                            let shared_val = min(cv, rv);
                            if (shared_val >= 1u) {
                                atomicSub(&SCRATCH_BUFFER[atomic_cand_offset + maxC], shared_val);
                                atomicSub(&SCRATCH_BUFFER[atomic_r_offset + maxC], shared_val);
                            }
                        }

                        // Add L_{testK} to Quotient Q
                        if (testK == 1u) {
                            atomicAdd(&SCRATCH_BUFFER[atomic_q_offset + 2u], 1u);
                        } else {
                            if (testK + 1u < MAX_BINS) {
                                atomicAdd(&SCRATCH_BUFFER[atomic_q_offset + testK + 1u], 1u);
                            }
                            if (testK >= 1u && testK - 1u >= 1u) {
                                atomicAdd(&SCRATCH_BUFFER[atomic_q_offset + testK - 1u], 1u);
                            }
                        }

                        // Greedy collapse R
                        for (var r_pass = 0u; r_pass < 32u; r_pass++) {
                            var rChanged = false;
                            for (var i = MAX_BINS - 1u; i >= 1u; i--) {
                                let v = atomicLoad(&SCRATCH_BUFFER[atomic_r_offset + i]);
                                if (v >= 2u) {
                                    let pairs = v / 2u;
                                    atomicSub(&SCRATCH_BUFFER[atomic_r_offset + i], pairs * 2u);
                                    if (i == 1u || i == 2u) {
                                        if (3u < MAX_BINS) { atomicAdd(&SCRATCH_BUFFER[atomic_r_offset + 3u], pairs); }
                                    } else {
                                        if (i + 1u < MAX_BINS) { atomicAdd(&SCRATCH_BUFFER[atomic_r_offset + i + 1u], pairs); }
                                        if (i >= 3u) { atomicAdd(&SCRATCH_BUFFER[atomic_r_offset + i - 2u], pairs); }
                                    }
                                    rChanged = true;
                                }
                                let v_new = atomicLoad(&SCRATCH_BUFFER[atomic_r_offset + i]);
                                let v_m1 = atomicLoad(&SCRATCH_BUFFER[atomic_r_offset + i - 1u]);
                                if (v_new >= 1u && v_m1 >= 1u) {
                                    atomicSub(&SCRATCH_BUFFER[atomic_r_offset + i], 1u);
                                    atomicSub(&SCRATCH_BUFFER[atomic_r_offset + i - 1u], 1u);
                                    if (i + 1u < MAX_BINS) { atomicAdd(&SCRATCH_BUFFER[atomic_r_offset + i + 1u], 1u); }
                                    rChanged = true;
                                }
                            }
                            if (!rChanged) { break; }
                        }

                        if (atomicLoad(&SCRATCH_BUFFER[atomic_r_offset + 1u]) >= 1u && atomicLoad(&SCRATCH_BUFFER[atomic_r_offset + 2u]) == 0u) {
                            atomicStore(&SCRATCH_BUFFER[atomic_r_offset + 2u], atomicLoad(&SCRATCH_BUFFER[atomic_r_offset + 1u]));
                            atomicStore(&SCRATCH_BUFFER[atomic_r_offset + 1u], 0u);
                        }

                        found = true;
                        break;
                    }
                }
                if (!found) { break; }
            }
        }
    }
    workgroupBarrier();

    // Final Parallel Greedy Collapse on Quotient (3-Phase Metronome)
    for (var iter_pass = 0u; iter_pass < 384u; iter_pass++) {
        let phase = iter_pass % 3u;
        for (var i = thread_idx; i < MAX_BINS; i += 256u) {
            if (i % 3u == phase && i >= 1u) {
                let v_i = atomicLoad(&SCRATCH_BUFFER[atomic_q_offset + i]);
                if (v_i >= 2u) {
                    let pairs = v_i / 2u;
                    atomicSub(&SCRATCH_BUFFER[atomic_q_offset + i], pairs * 2u);
                    if (i == 1u || i == 2u) {
                        if (3u < MAX_BINS) { atomicAdd(&SCRATCH_BUFFER[atomic_q_offset + 3u], pairs); }
                    } else {
                        if (i + 1u < MAX_BINS) { atomicAdd(&SCRATCH_BUFFER[atomic_q_offset + i + 1u], pairs); }
                        if (i >= 3u) { atomicAdd(&SCRATCH_BUFFER[atomic_q_offset + i - 2u], pairs); }
                    }
                } else {
                    let v_im1 = atomicLoad(&SCRATCH_BUFFER[atomic_q_offset + i - 1u]);
                    if (v_i >= 1u && v_im1 >= 1u) {
                        atomicSub(&SCRATCH_BUFFER[atomic_q_offset + i], 1u);
                        atomicSub(&SCRATCH_BUFFER[atomic_q_offset + i - 1u], 1u);
                        if (i + 1u < MAX_BINS) { atomicAdd(&SCRATCH_BUFFER[atomic_q_offset + i + 1u], 1u); }
                    }
                }
            }
        }
        workgroupBarrier();
    }

    if (thread_idx == 0u) {
        if (atomicLoad(&SCRATCH_BUFFER[atomic_q_offset + 1u]) >= 1u && atomicLoad(&SCRATCH_BUFFER[atomic_q_offset + 2u]) == 0u) {
            atomicStore(&SCRATCH_BUFFER[atomic_q_offset + 2u], atomicLoad(&SCRATCH_BUFFER[atomic_q_offset + 1u]));
            atomicStore(&SCRATCH_BUFFER[atomic_q_offset + 1u], 0u);
        }
    }
    workgroupBarrier();

    // Parallel Pack Quotient to output_acc
    for (var w = thread_idx; w < LIMB_COUNT; w += 256u) {
        var packed_word = 0u;
        for (var b = 0u; b < 32u; b++) {
            let bin_idx = w * 32u + b;
            if (bin_idx < MAX_BINS) {
                if (atomicLoad(&SCRATCH_BUFFER[atomic_q_offset + bin_idx]) >= 1u) {
                    packed_word |= (1u << b);
                }
            }
        }
        HEAP[${i} + w] = packed_word;
    }
    workgroupBarrier();
`}},qt=class extends R{constructor(){super(`golden_matrix_transform`),this.is_intra_op_parallel=!0}getResources(e={}){let t=e.maxBins||1024,n=e.limbCount||Math.ceil(t/32);return{bindings:[{name:`input_val`,type:`storage`,access:`read`,dataType:`array<u32>`,role:`input`,size:n},{name:`glog_val`,type:`storage`,access:`read`,dataType:`array<u32>`,role:`input`,size:n},{name:`matrix_out`,type:`storage`,access:`read_write`,dataType:`array<u32>`,role:`output`,size:n}],uniforms:[{name:`maxBins`,type:`uniform`,access:`read`,dataType:`u32`,role:`uniform`},{name:`delta_scaled`,type:`uniform`,access:`read`,dataType:`u32`,role:`uniform`},{name:`fp_limbs`,type:`uniform`,access:`read`,dataType:`u32`,role:`uniform`}],workgroup_vars:[{name:`wg_done`,type:`u32`},{name:`wg_gmt_cur`,type:`array<u32, 64>`},{name:`wg_gmt_prev`,type:`array<u32, 64>`},{name:`wg_gmt_rem`,type:`array<u32, 64>`},{name:`wg_gmt_next`,type:`array<u32, 64>`}]}}getExecutionWGSL(e,t={}){let n=e.get(`input_val`),r=e.get(`glog_val`),i=e.get(`matrix_out`),a=e.get(`maxBins`),o=e.get(`delta_scaled`),s=e.get(`fp_limbs`);return`
    let MAX_BINS = ${a};
    let max_sram_limbs = min(LIMB_COUNT, 64u);
    let atomic_offset = ${e.get(`scratch_atomic_ptr`)};
    let atomic_matrix_offset = atomic_offset + 10u;

    // Parallel clear of output bit-bins and load of input_val into on-chip SRAM
    for (var i = thread_idx; i < MAX_BINS; i += 256u) {
        atomicStore(&SCRATCH_BUFFER[atomic_matrix_offset + i], 0u);
    }
    for (var l = thread_idx; l < 64u; l += 256u) {
        wg_gmt_cur[l] = 0u;
        wg_gmt_prev[l] = 0u;
        wg_gmt_next[l] = 0u;
        if (l < max_sram_limbs) {
            wg_gmt_rem[l] = HEAP[${n} + l];
        } else {
            wg_gmt_rem[l] = 0u;
        }
    }
    workgroupBarrier();

    // STAGE 1 & 2: Single Engine gLog Anchor + SRAM Remainder Curve Fit & Cutoff Trim
    if (thread_idx == 0u) {
        var rem_limbs = 0u;
        for (var l = 0u; l < max_sram_limbs; l++) {
            let idx = max_sram_limbs - 1u - l;
            if (wg_gmt_rem[idx] != 0u) {
                rem_limbs = idx + 1u;
                break;
            }
        }

        if (rem_limbs == 1u && wg_gmt_rem[0] == 1u) {
            if (2u < MAX_BINS) {
                atomicStore(&SCRATCH_BUFFER[atomic_matrix_offset + 2u], 1u);
            }
        } else if (rem_limbs > 0u) {
            let FP_LIMBS = ${s};
            let glog_ptr = ${r};
            let _threshold = ${o};

            // Read the single engine gLog output: integer ordinal estimate N = floor(lg(V)) + 2
            let lg_int = HEAP[glog_ptr + FP_LIMBS];
            var target_k = clamp(lg_int + 2u, 2u, MAX_BINS - 1u);
            if (_threshold > 0u && FP_LIMBS > 0u && HEAP[glog_ptr + FP_LIMBS - 1u] >= 0xFFFF0000u && target_k + 1u < MAX_BINS) {
                // Pre-hint for even Fibonacci numbers where lg(F_{2m}) = (2m - 2) - epsilon
                target_k = target_k + 1u;
            }

            // Advance (cur, prev) = (F_k, F_{k-1}) to target_k in SRAM (zero extra gLog/gExp calls)
            var k = 2u;
            wg_gmt_cur[0] = 1u;  // F_2 = 1
            wg_gmt_prev[0] = 1u; // F_1 = 1
            var cur_limbs = 1u;
            var prev_limbs = 1u;

            while (k < target_k) {
                var carry = 0u;
                for (var l = 0u; l < cur_limbs; l++) {
                    let u = wg_gmt_cur[l];
                    let v = wg_gmt_prev[l];
                    let s1 = u + v;
                    let c1 = select(0u, 1u, s1 < u);
                    let s2 = s1 + carry;
                    let c2 = select(0u, 1u, s2 < s1);
                    wg_gmt_prev[l] = u;
                    wg_gmt_cur[l] = s2;
                    carry = c1 + c2;
                }
                prev_limbs = cur_limbs;
                if (carry > 0u && cur_limbs < max_sram_limbs) {
                    wg_gmt_prev[cur_limbs] = 0u;
                    wg_gmt_cur[cur_limbs] = carry;
                    cur_limbs = cur_limbs + 1u;
                }
                k = k + 1u;
            }

            // Pin exact highest G_N such that F_N <= V < F_{N+1}
            loop {
                if (k + 1u >= MAX_BINS) { break; }
                var carry = 0u;
                var next_limbs = cur_limbs;
                for (var l = 0u; l < cur_limbs; l++) {
                    let u = wg_gmt_cur[l];
                    let v = wg_gmt_prev[l];
                    let s1 = u + v;
                    let c1 = select(0u, 1u, s1 < u);
                    let s2 = s1 + carry;
                    let c2 = select(0u, 1u, s2 < s1);
                    wg_gmt_next[l] = s2;
                    carry = c1 + c2;
                }
                if (carry > 0u && next_limbs < max_sram_limbs) {
                    wg_gmt_next[next_limbs] = carry;
                    next_limbs = next_limbs + 1u;
                }

                var rem_ge_next = true;
                if (rem_limbs < next_limbs) {
                    rem_ge_next = false;
                } else if (rem_limbs == next_limbs) {
                    for (var step = 0u; step < next_limbs; step++) {
                        let idx = next_limbs - 1u - step;
                        if (wg_gmt_rem[idx] < wg_gmt_next[idx]) { rem_ge_next = false; break; }
                        if (wg_gmt_rem[idx] > wg_gmt_next[idx]) { break; }
                    }
                }
                if (!rem_ge_next) { break; }

                for (var l = 0u; l < next_limbs; l++) {
                    wg_gmt_prev[l] = wg_gmt_cur[l];
                    wg_gmt_cur[l] = wg_gmt_next[l];
                }
                prev_limbs = cur_limbs;
                cur_limbs = next_limbs;
                k = k + 1u;
            }

            while (k > 2u) {
                var rem_lt_cur = false;
                if (rem_limbs < cur_limbs) {
                    rem_lt_cur = true;
                } else if (rem_limbs == cur_limbs) {
                    for (var step = 0u; step < cur_limbs; step++) {
                        let idx = cur_limbs - 1u - step;
                        if (wg_gmt_rem[idx] < wg_gmt_cur[idx]) { rem_lt_cur = true; break; }
                        if (wg_gmt_rem[idx] > wg_gmt_cur[idx]) { break; }
                    }
                }
                if (!rem_lt_cur) { break; }

                // Reversible step down: F_{k-2} = F_k - F_{k-1}
                var borrow = 0u;
                for (var l = 0u; l < cur_limbs; l++) {
                    let u = wg_gmt_cur[l];
                    let v = wg_gmt_prev[l];
                    let d1 = u - v;
                    let b1 = select(0u, 1u, u < v);
                    let d2 = d1 - borrow;
                    let b2 = select(0u, 1u, d1 < borrow);
                    wg_gmt_cur[l] = v;
                    wg_gmt_prev[l] = d2;
                    borrow = b1 + b2;
                }
                while (cur_limbs > 1u && wg_gmt_cur[cur_limbs - 1u] == 0u) { cur_limbs = cur_limbs - 1u; }
                while (prev_limbs > 1u && wg_gmt_prev[prev_limbs - 1u] == 0u) { prev_limbs = prev_limbs - 1u; }
                k = k - 1u;
            }

            // Record highest G_N and subtract F_N to isolate remainder R = V - F_N < F_{N-1}
            atomicStore(&SCRATCH_BUFFER[atomic_matrix_offset + k], 1u);
            var borrow_top = 0u;
            for (var l = 0u; l < rem_limbs; l++) {
                let r_w = wg_gmt_rem[l];
                let c_w = select(0u, wg_gmt_cur[l], l < cur_limbs);
                let d1 = r_w - c_w;
                let b1 = select(0u, 1u, r_w < c_w);
                let d2 = d1 - borrow_top;
                let b2 = select(0u, 1u, d1 < borrow_top);
                wg_gmt_rem[l] = d2;
                borrow_top = b1 + b2;
            }
            while (rem_limbs > 0u && wg_gmt_rem[rem_limbs - 1u] == 0u) {
                rem_limbs = rem_limbs - 1u;
            }

            // Fit remainder R inside the (N-2 / N-3) envelope and trim immediately when R == 0
            if (rem_limbs > 0u && k >= 4u) {
                // Step down twice from F_N to F_{N-2} (since R < F_{N-1} is guaranteed)
                for (var s = 0u; s < 2u; s++) {
                    var b_step = 0u;
                    for (var l = 0u; l < cur_limbs; l++) {
                        let u = wg_gmt_cur[l];
                        let v = wg_gmt_prev[l];
                        let d1 = u - v;
                        let b1 = select(0u, 1u, u < v);
                        let d2 = d1 - b_step;
                        let b2 = select(0u, 1u, d1 < b_step);
                        wg_gmt_cur[l] = v;
                        wg_gmt_prev[l] = d2;
                        b_step = b1 + b2;
                    }
                    while (cur_limbs > 1u && wg_gmt_cur[cur_limbs - 1u] == 0u) { cur_limbs = cur_limbs - 1u; }
                    k = k - 1u;
                }

                while (rem_limbs > 0u && k >= 2u) {
                    var rem_ge_cur = true;
                    if (rem_limbs < cur_limbs) {
                        rem_ge_cur = false;
                    } else if (rem_limbs == cur_limbs) {
                        for (var step = 0u; step < cur_limbs; step++) {
                            let idx = cur_limbs - 1u - step;
                            if (wg_gmt_rem[idx] < wg_gmt_cur[idx]) { rem_ge_cur = false; break; }
                            if (wg_gmt_rem[idx] > wg_gmt_cur[idx]) { break; }
                        }
                    }

                    if (rem_ge_cur) {
                        atomicStore(&SCRATCH_BUFFER[atomic_matrix_offset + k], 1u);
                        var b_sub = 0u;
                        for (var l = 0u; l < rem_limbs; l++) {
                            let r_w = wg_gmt_rem[l];
                            let c_w = select(0u, wg_gmt_cur[l], l < cur_limbs);
                            let d1 = r_w - c_w;
                            let b1 = select(0u, 1u, r_w < c_w);
                            let d2 = d1 - b_sub;
                            let b2 = select(0u, 1u, d1 < b_sub);
                            wg_gmt_rem[l] = d2;
                            b_sub = b1 + b2;
                        }
                        while (rem_limbs > 0u && wg_gmt_rem[rem_limbs - 1u] == 0u) {
                            rem_limbs = rem_limbs - 1u;
                        }
                        // Curve has met input_val exactly — cut off / trim immediately!
                        if (rem_limbs == 0u || k < 4u) {
                            break;
                        }
                        for (var s = 0u; s < 2u; s++) {
                            var b_step = 0u;
                            for (var l = 0u; l < cur_limbs; l++) {
                                let u = wg_gmt_cur[l];
                                let v = wg_gmt_prev[l];
                                let d1 = u - v;
                                let b1 = select(0u, 1u, u < v);
                                let d2 = d1 - b_step;
                                let b2 = select(0u, 1u, d1 < b_step);
                                wg_gmt_cur[l] = v;
                                wg_gmt_prev[l] = d2;
                                b_step = b1 + b2;
                            }
                            while (cur_limbs > 1u && wg_gmt_cur[cur_limbs - 1u] == 0u) { cur_limbs = cur_limbs - 1u; }
                            k = k - 1u;
                        }
                    } else {
                        if (k == 2u) { break; }
                        var b_step = 0u;
                        for (var l = 0u; l < cur_limbs; l++) {
                            let u = wg_gmt_cur[l];
                            let v = wg_gmt_prev[l];
                            let d1 = u - v;
                            let b1 = select(0u, 1u, u < v);
                            let d2 = d1 - b_step;
                            let b2 = select(0u, 1u, d1 < b_step);
                            wg_gmt_cur[l] = v;
                            wg_gmt_prev[l] = d2;
                            b_step = b1 + b2;
                        }
                        while (cur_limbs > 1u && wg_gmt_cur[cur_limbs - 1u] == 0u) { cur_limbs = cur_limbs - 1u; }
                        k = k - 1u;
                    }
                }
            }
        }
    }
    workgroupBarrier();

    // STAGE 3: Parallel Pack Golden Matrix Output to matrix_out
    for (var w = thread_idx; w < LIMB_COUNT; w += 256u) {
        var packed_word = 0u;
        for (var b = 0u; b < 32u; b++) {
            let bin_idx = w * 32u + b;
            if (bin_idx < MAX_BINS) {
                if (atomicLoad(&SCRATCH_BUFFER[atomic_matrix_offset + bin_idx]) >= 1u) {
                    packed_word |= (1u << b);
                }
            }
        }
        HEAP[${i} + w] = packed_word;
    }
    workgroupBarrier();
`}},Jt=class extends R{constructor(){super(`lucas_matrix_transform`),this.is_intra_op_parallel=!0}getResources(e={}){let t=e.maxBins||1024,n=e.limbCount||Math.ceil(t/32);return{bindings:[{name:`input_val`,type:`storage`,access:`read`,dataType:`array<u32>`,role:`input`,size:n},{name:`glog_val`,type:`storage`,access:`read`,dataType:`array<u32>`,role:`input`,size:n},{name:`matrix_out`,type:`storage`,access:`read_write`,dataType:`array<u32>`,role:`output`,size:n}],uniforms:[{name:`maxBins`,type:`uniform`,access:`read`,dataType:`u32`,role:`uniform`},{name:`delta_scaled`,type:`uniform`,access:`read`,dataType:`u32`,role:`uniform`},{name:`fp_limbs`,type:`uniform`,access:`read`,dataType:`u32`,role:`uniform`}],workgroup_vars:[{name:`wg_done`,type:`u32`},{name:`wg_lmt_cur`,type:`array<u32, 64>`},{name:`wg_lmt_prev`,type:`array<u32, 64>`},{name:`wg_lmt_rem`,type:`array<u32, 64>`},{name:`wg_lmt_next`,type:`array<u32, 64>`}]}}getExecutionWGSL(e,t={}){let n=e.get(`input_val`),r=e.get(`glog_val`),i=e.get(`matrix_out`),a=e.get(`maxBins`),o=e.get(`delta_scaled`),s=e.get(`fp_limbs`);return`
    let MAX_BINS = ${a};
    let max_sram_limbs = min(LIMB_COUNT, 64u);
    let atomic_offset = ${e.get(`scratch_atomic_ptr`)};
    let atomic_matrix_offset = atomic_offset + 10u;

    // Parallel clear of output bit-bins and load of input_val into on-chip SRAM
    for (var i = thread_idx; i < MAX_BINS; i += 256u) {
        atomicStore(&SCRATCH_BUFFER[atomic_matrix_offset + i], 0u);
    }
    for (var l = thread_idx; l < 64u; l += 256u) {
        wg_lmt_cur[l] = 0u;
        wg_lmt_prev[l] = 0u;
        wg_lmt_next[l] = 0u;
        if (l < max_sram_limbs) {
            wg_lmt_rem[l] = HEAP[${n} + l];
        } else {
            wg_lmt_rem[l] = 0u;
        }
    }
    workgroupBarrier();

    // STAGE 1 & 2: Single Engine gLog Anchor + SRAM Lucas Remainder Curve Fit & Cutoff Trim
    if (thread_idx == 0u) {
        var rem_limbs = 0u;
        for (var l = 0u; l < max_sram_limbs; l++) {
            let idx = max_sram_limbs - 1u - l;
            if (wg_lmt_rem[idx] != 0u) {
                rem_limbs = idx + 1u;
                break;
            }
        }

        if (rem_limbs == 1u && wg_lmt_rem[0] == 1u) {
            if (1u < MAX_BINS) {
                atomicStore(&SCRATCH_BUFFER[atomic_matrix_offset + 1u], 1u); // L_1 = 1
            }
        } else if (rem_limbs == 1u && wg_lmt_rem[0] == 2u) {
            atomicStore(&SCRATCH_BUFFER[atomic_matrix_offset + 0u], 1u); // L_0 = 2
        } else if (rem_limbs > 0u) {
            let FP_LIMBS = ${s};
            let glog_ptr = ${r};
            let _threshold = ${o};

            let lg_int = HEAP[glog_ptr + FP_LIMBS];
            var frac_word = 0u;
            if (FP_LIMBS > 0u) {
                frac_word = HEAP[glog_ptr + FP_LIMBS - 1u];
            }

            var target_k = max(2u, lg_int);
            if (_threshold > 0u && frac_word >= 0xC0000000u && target_k + 1u < MAX_BINS) {
                target_k = target_k + 1u;
            }
            target_k = min(target_k, MAX_BINS - 1u);

            // Advance (cur, prev) = (L_k, L_{k-1}) from k = 2 (L_2 = 3, L_1 = 1) in SRAM
            var k = 2u;
            wg_lmt_cur[0] = 3u;  // L_2 = 3
            wg_lmt_prev[0] = 1u; // L_1 = 1
            var cur_limbs = 1u;
            var prev_limbs = 1u;

            while (k < target_k) {
                var carry = 0u;
                for (var l = 0u; l < cur_limbs; l++) {
                    let u = wg_lmt_cur[l];
                    let v = wg_lmt_prev[l];
                    let s1 = u + v;
                    let c1 = select(0u, 1u, s1 < u);
                    let s2 = s1 + carry;
                    let c2 = select(0u, 1u, s2 < s1);
                    wg_lmt_prev[l] = u;
                    wg_lmt_cur[l] = s2;
                    carry = c1 + c2;
                }
                prev_limbs = cur_limbs;
                if (carry > 0u && cur_limbs < max_sram_limbs) {
                    wg_lmt_prev[cur_limbs] = 0u;
                    wg_lmt_cur[cur_limbs] = carry;
                    cur_limbs = cur_limbs + 1u;
                }
                k = k + 1u;
            }

            // Pin exact highest L_k such that L_k <= V < L_{k+1}
            loop {
                if (k + 1u >= MAX_BINS) { break; }
                var carry = 0u;
                var next_limbs = cur_limbs;
                for (var l = 0u; l < cur_limbs; l++) {
                    let u = wg_lmt_cur[l];
                    let v = wg_lmt_prev[l];
                    let s1 = u + v;
                    let c1 = select(0u, 1u, s1 < u);
                    let s2 = s1 + carry;
                    let c2 = select(0u, 1u, s2 < s1);
                    wg_lmt_next[l] = s2;
                    carry = c1 + c2;
                }
                if (carry > 0u && next_limbs < max_sram_limbs) {
                    wg_lmt_next[next_limbs] = carry;
                    next_limbs = next_limbs + 1u;
                }

                var rem_ge_next = true;
                if (rem_limbs < next_limbs) {
                    rem_ge_next = false;
                } else if (rem_limbs == next_limbs) {
                    for (var step = 0u; step < next_limbs; step++) {
                        let idx = next_limbs - 1u - step;
                        if (wg_lmt_rem[idx] < wg_lmt_next[idx]) { rem_ge_next = false; break; }
                        if (wg_lmt_rem[idx] > wg_lmt_next[idx]) { break; }
                    }
                }
                if (!rem_ge_next) { break; }

                for (var l = 0u; l < next_limbs; l++) {
                    wg_lmt_prev[l] = wg_lmt_cur[l];
                    wg_lmt_cur[l] = wg_lmt_next[l];
                }
                prev_limbs = cur_limbs;
                cur_limbs = next_limbs;
                k = k + 1u;
            }

            while (k > 2u) {
                var rem_lt_cur = false;
                if (rem_limbs < cur_limbs) {
                    rem_lt_cur = true;
                } else if (rem_limbs == cur_limbs) {
                    for (var step = 0u; step < cur_limbs; step++) {
                        let idx = cur_limbs - 1u - step;
                        if (wg_lmt_rem[idx] < wg_lmt_cur[idx]) { rem_lt_cur = true; break; }
                        if (wg_lmt_rem[idx] > wg_lmt_cur[idx]) { break; }
                    }
                }
                if (!rem_lt_cur) { break; }

                var borrow = 0u;
                for (var l = 0u; l < cur_limbs; l++) {
                    let u = wg_lmt_cur[l];
                    let v = wg_lmt_prev[l];
                    let d1 = u - v;
                    let b1 = select(0u, 1u, u < v);
                    let d2 = d1 - borrow;
                    let b2 = select(0u, 1u, d1 < borrow);
                    wg_lmt_cur[l] = v;
                    wg_lmt_prev[l] = d2;
                    borrow = b1 + b2;
                }
                while (cur_limbs > 1u && wg_lmt_cur[cur_limbs - 1u] == 0u) { cur_limbs = cur_limbs - 1u; }
                while (prev_limbs > 1u && wg_lmt_prev[prev_limbs - 1u] == 0u) { prev_limbs = prev_limbs - 1u; }
                k = k - 1u;
            }

            // Record highest Lucas anchor L_k and subtract to isolate R = V - L_k < L_{k-1}
            atomicStore(&SCRATCH_BUFFER[atomic_matrix_offset + k], 1u);
            var borrow_top = 0u;
            for (var l = 0u; l < rem_limbs; l++) {
                let r_w = wg_lmt_rem[l];
                let c_w = select(0u, wg_lmt_cur[l], l < cur_limbs);
                let d1 = r_w - c_w;
                let b1 = select(0u, 1u, r_w < c_w);
                let d2 = d1 - borrow_top;
                let b2 = select(0u, 1u, d1 < borrow_top);
                wg_lmt_rem[l] = d2;
                borrow_top = b1 + b2;
            }
            while (rem_limbs > 0u && wg_lmt_rem[rem_limbs - 1u] == 0u) {
                rem_limbs = rem_limbs - 1u;
            }

            // Fit remainder R inside (k-2 / k-3) envelope and trim immediately when R == 0
            if (rem_limbs > 0u) {
                let is_tiny_rem = (rem_limbs == 1u && wg_lmt_rem[0] < 3u);
                if (!is_tiny_rem && k >= 4u) {
                    for (var s = 0u; s < 2u; s++) {
                        var b_step = 0u;
                        for (var l = 0u; l < cur_limbs; l++) {
                            let u = wg_lmt_cur[l];
                            let v = wg_lmt_prev[l];
                            let d1 = u - v;
                            let b1 = select(0u, 1u, u < v);
                            let d2 = d1 - b_step;
                            let b2 = select(0u, 1u, d1 < b_step);
                            wg_lmt_cur[l] = v;
                            wg_lmt_prev[l] = d2;
                            b_step = b1 + b2;
                        }
                        while (cur_limbs > 1u && wg_lmt_cur[cur_limbs - 1u] == 0u) { cur_limbs = cur_limbs - 1u; }
                        k = k - 1u;
                    }

                    while (rem_limbs > 0u && k >= 2u) {
                        if (rem_limbs == 1u && wg_lmt_rem[0] < 3u) {
                            break;
                        }
                        var rem_ge_cur = true;
                        if (rem_limbs < cur_limbs) {
                            rem_ge_cur = false;
                        } else if (rem_limbs == cur_limbs) {
                            for (var step = 0u; step < cur_limbs; step++) {
                                let idx = cur_limbs - 1u - step;
                                if (wg_lmt_rem[idx] < wg_lmt_cur[idx]) { rem_ge_cur = false; break; }
                                if (wg_lmt_rem[idx] > wg_lmt_cur[idx]) { break; }
                            }
                        }

                        if (rem_ge_cur) {
                            atomicStore(&SCRATCH_BUFFER[atomic_matrix_offset + k], 1u);
                            var b_sub = 0u;
                            for (var l = 0u; l < rem_limbs; l++) {
                                let r_w = wg_lmt_rem[l];
                                let c_w = select(0u, wg_lmt_cur[l], l < cur_limbs);
                                let d1 = r_w - c_w;
                                let b1 = select(0u, 1u, r_w < c_w);
                                let d2 = d1 - b_sub;
                                let b2 = select(0u, 1u, d1 < b_sub);
                                wg_lmt_rem[l] = d2;
                                b_sub = b1 + b2;
                            }
                            while (rem_limbs > 0u && wg_lmt_rem[rem_limbs - 1u] == 0u) {
                                rem_limbs = rem_limbs - 1u;
                            }
                            if (rem_limbs == 0u || k < 4u) {
                                break;
                            }
                            for (var s = 0u; s < 2u; s++) {
                                var b_step = 0u;
                                for (var l = 0u; l < cur_limbs; l++) {
                                    let u = wg_lmt_cur[l];
                                    let v = wg_lmt_prev[l];
                                    let d1 = u - v;
                                    let b1 = select(0u, 1u, u < v);
                                    let d2 = d1 - b_step;
                                    let b2 = select(0u, 1u, d1 < b_step);
                                    wg_lmt_cur[l] = v;
                                    wg_lmt_prev[l] = d2;
                                    b_step = b1 + b2;
                                }
                                while (cur_limbs > 1u && wg_lmt_cur[cur_limbs - 1u] == 0u) { cur_limbs = cur_limbs - 1u; }
                                k = k - 1u;
                            }
                        } else {
                            if (k == 2u) { break; }
                            var b_step = 0u;
                            for (var l = 0u; l < cur_limbs; l++) {
                                let u = wg_lmt_cur[l];
                                let v = wg_lmt_prev[l];
                                let d1 = u - v;
                                let b1 = select(0u, 1u, u < v);
                                let d2 = d1 - b_step;
                                let b2 = select(0u, 1u, d1 < b_step);
                                wg_lmt_cur[l] = v;
                                wg_lmt_prev[l] = d2;
                                b_step = b1 + b2;
                            }
                            while (cur_limbs > 1u && wg_lmt_cur[cur_limbs - 1u] == 0u) { cur_limbs = cur_limbs - 1u; }
                            k = k - 1u;
                        }
                    }
                }

                // Terminal Lucas basis completion for R in {1, 2}
                if (rem_limbs == 1u) {
                    if (wg_lmt_rem[0] == 2u) {
                        atomicStore(&SCRATCH_BUFFER[atomic_matrix_offset + 0u], 1u); // L_0 = 2
                    } else if (wg_lmt_rem[0] == 1u && 1u < MAX_BINS) {
                        atomicStore(&SCRATCH_BUFFER[atomic_matrix_offset + 1u], 1u); // L_1 = 1
                    }
                }
            }
        }
    }
    workgroupBarrier();

    // STAGE 3: Parallel Pack Lucas Matrix Output to matrix_out
    for (var w = thread_idx; w < LIMB_COUNT; w += 256u) {
        var packed_word = 0u;
        for (var b = 0u; b < 32u; b++) {
            let bin_idx = w * 32u + b;
            if (bin_idx < MAX_BINS) {
                if (atomicLoad(&SCRATCH_BUFFER[atomic_matrix_offset + bin_idx]) >= 1u) {
                    packed_word |= (1u << b);
                }
            }
        }
        HEAP[${i} + w] = packed_word;
    }
    workgroupBarrier();
`}},Yt=class extends R{constructor(){super(`banded_lucas_multiply`),this.is_intra_op_parallel=!0}getResources(e={}){let t=e.maxBins||1024,n=e.limbCount||Math.max(1,Math.ceil(t/32));return{bindings:[{name:`input_a`,type:`storage`,access:`read`,dataType:`array<u32>`,role:`input`,size:1},{name:`input_b_lucas`,type:`storage`,access:`read`,dataType:`array<u32>`,role:`input`,size:1},{name:`output_acc`,type:`storage`,access:`read_write`,dataType:`array<u32>`,role:`output`,size:Math.max(1,Math.ceil(t/n))}],uniforms:[{name:`maxBins`,type:`uniform`,access:`read`,dataType:`u32`,role:`uniform`},{name:`words_per_band`,type:`uniform`,access:`read`,dataType:`u32`,role:`uniform`}],workgroup_vars:[{name:`wg_lucas_count`,type:`u32`},{name:`wg_identity_count`,type:`u32`}]}}getExecutionWGSL(e,t={}){let n=e.get(`input_a`),r=e.get(`input_b_lucas`),i=e.get(`output_acc`);return`
    let MAX_BINS = ${e.get(`maxBins`)};
    let WORDS_PER_BAND = max(1u, ${e.get(`words_per_band`)});
    let BAND_WIDTH = WORDS_PER_BAND * 32u;
    let NUM_BANDS = (LIMB_COUNT + WORDS_PER_BAND - 1u) / WORDS_PER_BAND;

    let atomic_offset = ${e.get(`scratch_atomic_ptr`)};
    let roots_offset = ${e.get(`scratch_heap_ptr`)};
    let atomic_acc_offset = atomic_offset + 10u;
    let atomic_weights_offset = atomic_offset + MAX_BINS + 10u;

    // Initialize scratch storage in parallel (zero-out accumulator and weights)
    for (var i = thread_idx; i < MAX_BINS; i += 256u) {
        atomicStore(&SCRATCH_BUFFER[atomic_acc_offset + i], 0u);
        atomicStore(&SCRATCH_BUFFER[atomic_weights_offset + i], 0u);
    }
    workgroupBarrier();

    // STAGE 1: Extract Active Lucas Roots from B and Expand to Even Roots + Identity
    if (thread_idx == 0u) {
        var identity_count = 0u;
        for (var w = 0u; w < LIMB_COUNT; w++) {
            var word = HEAP[${r} + w];
            if (word != 0u) {
                for (var b = 0u; b < 32u; b++) {
                    if (((word >> b) & 1u) == 1u) {
                        let k = w * 32u + b;
                        if (k == 0u) {
                            identity_count += 2u;
                        } else if (k == 1u) {
                            identity_count++;
                        } else if (k % 2u == 0u) {
                            atomicAdd(&SCRATCH_BUFFER[atomic_weights_offset + k], 1u);
                        } else if (k >= 3u) {
                            // Odd Lucas expansion: L_k = 1 + L_2 + L_4 + ... + L_{k-1}
                            identity_count++;
                            for (var j = 2u; j < k; j += 2u) {
                                atomicAdd(&SCRATCH_BUFFER[atomic_weights_offset + j], 1u);
                            }
                        }
                    }
                }
            }
        }

        // Collect distinct even roots and their combined weights
        var distinct_count = 0u;
        for (var k = 2u; k < MAX_BINS; k += 2u) {
            let wt = atomicLoad(&SCRATCH_BUFFER[atomic_weights_offset + k]);
            if (wt > 0u && distinct_count < MAX_BINS) {
                HEAP[roots_offset + distinct_count] = k;
                HEAP[roots_offset + MAX_BINS + distinct_count] = wt;
                distinct_count++;
            }
        }
        wg_lucas_count = distinct_count;
        wg_identity_count = identity_count;
    }
    workgroupBarrier();

    let lucas_count = workgroupUniformLoad(&wg_lucas_count);
    let identity_count = workgroupUniformLoad(&wg_identity_count);

    // STAGE 2: 1D Banded Strictly-Positive Butterfly
    if (identity_count > 0u) {
        for (var band_idx = thread_idx; band_idx < NUM_BANDS; band_idx += 256u) {
            let band_anchor = band_idx * BAND_WIDTH;
            for (var w = 0u; w < WORDS_PER_BAND; w++) {
                let limb_idx = band_idx * WORDS_PER_BAND + w;
                if (limb_idx >= LIMB_COUNT) { break; }
                let word_a = HEAP[${n} + limb_idx];
                if (word_a == 0u) { continue; }

                let word_anchor = band_anchor + w * 32u;
                var temp = word_a;
                while (temp != 0u) {
                    let b = countTrailingZeros(temp);
                    temp &= temp - 1u;
                    let r = word_anchor + b;
                    if (r < MAX_BINS) {
                        atomicAdd(&SCRATCH_BUFFER[atomic_acc_offset + r], identity_count);
                    }
                }
            }
        }
    }

    for (var d = 0u; d < MAX_BINS; d++) {
        if (d >= lucas_count) { break; }
        let k = HEAP[roots_offset + d];
        let weight = HEAP[roots_offset + MAX_BINS + d];

        for (var band_idx = thread_idx; band_idx < NUM_BANDS; band_idx += 256u) {
            let band_anchor = band_idx * BAND_WIDTH;

            for (var w = 0u; w < WORDS_PER_BAND; w++) {
                let limb_idx = band_idx * WORDS_PER_BAND + w;
                if (limb_idx >= LIMB_COUNT) { break; }
                let word_a = HEAP[${n} + limb_idx];
                if (word_a == 0u) { continue; }

                let word_anchor = band_anchor + w * 32u;
                var temp = word_a;
                while (temp != 0u) {
                    let b = countTrailingZeros(temp);
                    temp &= temp - 1u;
                    let r = word_anchor + b;

                    if (r > k) {
                        if (r + k < MAX_BINS) {
                            atomicAdd(&SCRATCH_BUFFER[atomic_acc_offset + r + k], weight);
                        }
                        atomicAdd(&SCRATCH_BUFFER[atomic_acc_offset + r - k], weight);
                    } else if (r == k) {
                        if (2u * k < MAX_BINS) {
                            atomicAdd(&SCRATCH_BUFFER[atomic_acc_offset + 2u * k], weight);
                        }
                    } else if (r % 2u != 0u) {
                        if (r + k < MAX_BINS) {
                            atomicAdd(&SCRATCH_BUFFER[atomic_acc_offset + r + k], weight);
                        }
                        atomicAdd(&SCRATCH_BUFFER[atomic_acc_offset + k - r], weight);
                    } else {
                        for (var j = 1u; j <= r; j++) {
                            let idx = k + r - (2u * j - 1u);
                            if (idx < MAX_BINS) {
                                atomicAdd(&SCRATCH_BUFFER[atomic_acc_offset + idx], weight);
                            }
                        }
                    }
                }
            }
        }
    }
    workgroupBarrier();

    // Parallel emit of unsigned ordinal weight spectrum (Stage 3 decoupled)
    for (var s = thread_idx; s < MAX_BINS; s += 256u) {
        HEAP[${i} + s] = atomicLoad(&SCRATCH_BUFFER[atomic_acc_offset + s]);
    }
    workgroupBarrier();
`}},Xt=class extends R{constructor(){super(`mwn_golden_multiply`),this.is_intra_op_parallel=!0}getResources(e={}){let t=e.maxBins||1024,n=e.limbCount||Math.max(1,Math.ceil(t/32));return{bindings:[{name:`input_a`,type:`storage`,access:`read`,dataType:`array<u32>`,role:`input`,size:1},{name:`input_b_lucas`,type:`storage`,access:`read`,dataType:`array<u32>`,role:`input`,size:1},{name:`output_spectrum`,type:`storage`,access:`read_write`,dataType:`array<u32>`,role:`output`,size:Math.max(1,Math.ceil(t/n))}],uniforms:[{name:`maxBins`,type:`uniform`,access:`read`,dataType:`u32`,role:`uniform`},{name:`words_per_band`,type:`uniform`,access:`read`,dataType:`u32`,role:`uniform`},{name:`ordinal_mode`,type:`uniform`,access:`read`,dataType:`u32`,role:`uniform`}],workgroup_vars:[{name:`wg_mwn_a_count`,type:`u32`},{name:`wg_mwn_b_count`,type:`u32`}]}}getExecutionWGSL(e,t={}){let n=e.get(`input_a`),r=e.get(`input_b_lucas`),i=e.get(`output_spectrum`),a=e.get(`maxBins`),o=e.get(`ordinal_mode`),s=e.get(`scratch_atomic_ptr`),c=e.get(`scratch_heap_ptr`);return`
    let MAX_BINS = ${a};
    let ORDINAL_MODE = ${o};

    let atomic_acc_offset = ${s} + 10u;
    let a_roots_offset = ${c};
    let b_roots_offset = ${c} + MAX_BINS;

    // Parallel clear of signed two's-complement ordinal weight accumulator
    for (var i = thread_idx; i < MAX_BINS; i += 256u) {
        atomicStore(&SCRATCH_BUFFER[atomic_acc_offset + i], 0u);
    }
    workgroupBarrier();

    // STAGE 1: Extract Compact Ordinal Lists for A (Fibonacci) and B (Lucas)
    if (thread_idx == 0u) {
        var count_a = 0u;
        var count_b = 0u;
        if (ORDINAL_MODE == 1u) {
            let na = min(HEAP[${n}], MAX_BINS);
            for (var idx = 0u; idx < na; idx++) {
                HEAP[a_roots_offset + count_a] = HEAP[${n} + 1u + idx];
                count_a++;
            }
            let nb = min(HEAP[${r}], MAX_BINS);
            for (var idx = 0u; idx < nb; idx++) {
                HEAP[b_roots_offset + count_b] = HEAP[${r} + 1u + idx];
                count_b++;
            }
        } else {
            for (var w = 0u; w < LIMB_COUNT; w++) {
                var word_a = HEAP[${n} + w];
                while (word_a != 0u) {
                    let b = countTrailingZeros(word_a);
                    word_a &= word_a - 1u;
                    HEAP[a_roots_offset + count_a] = w * 32u + b;
                    count_a++;
                }
                var word_b = HEAP[${r} + w];
                while (word_b != 0u) {
                    let b = countTrailingZeros(word_b);
                    word_b &= word_b - 1u;
                    HEAP[b_roots_offset + count_b] = w * 32u + b;
                    count_b++;
                }
            }
        }
        wg_mwn_a_count = count_a;
        wg_mwn_b_count = count_b;
    }
    workgroupBarrier();

    let count_a = workgroupUniformLoad(&wg_mwn_a_count);
    let count_b = workgroupUniformLoad(&wg_mwn_b_count);
    let total_pairs = count_a * count_b;

    // STAGE 2: 256-Thread Flat-Parallel Direct 2-Term Lucas Butterfly in Ordinal Space
    // Each pair (r, k) executes in O(1) with at most 2 atomic updates and ZERO loops.
    for (var pair_idx = thread_idx; pair_idx < total_pairs; pair_idx += 256u) {
        let a_idx = pair_idx / count_b;
        let b_idx = pair_idx % count_b;
        let r = HEAP[a_roots_offset + a_idx];
        let k = HEAP[b_roots_offset + b_idx];

        let sum_rk = r + k;
        if (sum_rk < MAX_BINS) {
            atomicAdd(&SCRATCH_BUFFER[atomic_acc_offset + sum_rk], 1u);
        }

        if (r > k) {
            let diff_rk = r - k;
            if (k % 2u == 0u) {
                atomicAdd(&SCRATCH_BUFFER[atomic_acc_offset + diff_rk], 1u);
            } else {
                atomicSub(&SCRATCH_BUFFER[atomic_acc_offset + diff_rk], 1u);
            }
        } else if (r < k) {
            let diff_kr = k - r;
            if (r % 2u != 0u) {
                atomicAdd(&SCRATCH_BUFFER[atomic_acc_offset + diff_kr], 1u);
            } else {
                atomicSub(&SCRATCH_BUFFER[atomic_acc_offset + diff_kr], 1u);
            }
        }
    }
    workgroupBarrier();

    // Parallel emit of signed ordinal weight spectrum
    for (var s = thread_idx; s < MAX_BINS; s += 256u) {
        HEAP[${i} + s] = atomicLoad(&SCRATCH_BUFFER[atomic_acc_offset + s]);
    }
    workgroupBarrier();
`}},Zt=class extends R{constructor(){super(`golden_materialize`),this.is_intra_op_parallel=!0}getResources(e={}){let t=e.maxBins||1024,n=e.limbCount||Math.max(1,Math.ceil(t/32));return{bindings:[{name:`input_spectrum`,type:`storage`,access:`read`,dataType:`array<u32>`,role:`input`,size:(e.input_mode||0)===1?1:Math.max(1,Math.ceil(t/n))},{name:`output_mwn`,type:`storage`,access:`read_write`,dataType:`array<u32>`,role:`output`,size:1}],uniforms:[{name:`maxBins`,type:`uniform`,access:`read`,dataType:`u32`,role:`uniform`},{name:`input_mode`,type:`uniform`,access:`read`,dataType:`u32`,role:`uniform`}],workgroup_vars:[{name:`wg_clenshaw_u`,type:`array<u32, 128>`},{name:`wg_clenshaw_v`,type:`array<u32, 128>`}]}}getExecutionWGSL(e,t={}){let n=e.get(`input_spectrum`),r=e.get(`output_mwn`);return`
    let MAX_BINS = ${e.get(`maxBins`)};
    let INPUT_MODE = ${e.get(`input_mode`)};
    let atomic_offset = ${e.get(`scratch_atomic_ptr`)};

    if (thread_idx == 0u) {
        atomicStore(&SCRATCH_BUFFER[atomic_offset], 0u);
    }
    for (var l = thread_idx; l < 128u; l += 256u) {
        wg_clenshaw_u[l] = 0u;
        wg_clenshaw_v[l] = 0u;
    }
    workgroupBarrier();

    // Parallel scan across all 256 threads to locate highest active ordinal max_s
    var local_max_s = 0u;
    for (var s = thread_idx; s < MAX_BINS; s += 256u) {
        if (s >= 1u) {
            var non_zero = false;
            if (INPUT_MODE == 1u) {
                let w = s / 32u;
                let b = s % 32u;
                if (w < LIMB_COUNT && ((HEAP[${n} + w] >> b) & 1u) != 0u) {
                    non_zero = true;
                }
            } else {
                if (HEAP[${n} + s] != 0u) {
                    non_zero = true;
                }
            }
            if (non_zero) {
                local_max_s = max(local_max_s, s);
            }
        }
    }
    if (local_max_s > 0u) {
        atomicMax(&SCRATCH_BUFFER[atomic_offset], local_max_s);
    }
    workgroupBarrier();

    // Downward Clenshaw Fibonacci Recurrence in on-chip SRAM
    if (thread_idx == 0u) {
        let max_s = min(atomicLoad(&SCRATCH_BUFFER[atomic_offset]), MAX_BINS - 1u);
        let max_limbs = min(LIMB_COUNT, 128u);
        if (max_s >= 1u) {
            var active_limbs = 1u;
            for (var step = 0u; step < max_s; step++) {
                let s = max_s - step;
                var net_pos = 0u;
                var net_neg = 0u;
                if (INPUT_MODE == 1u) {
                    let w = s / 32u;
                    let b = s % 32u;
                    if (w < LIMB_COUNT) {
                        net_pos = (HEAP[${n} + w] >> b) & 1u;
                    }
                } else {
                    let raw_w = bitcast<i32>(HEAP[${n} + s]);
                    net_pos = select(0u, u32(raw_w), raw_w > 0);
                    net_neg = select(0u, u32(-raw_w), raw_w < 0);
                }

                var carry = net_pos;
                for (var l = 0u; l < active_limbs; l++) {
                    let u_val = wg_clenshaw_u[l];
                    let v_val = wg_clenshaw_v[l];
                    let sum1 = u_val + v_val;
                    let c1 = select(0u, 1u, sum1 < u_val);
                    let sum2 = sum1 + carry;
                    let c2 = select(0u, 1u, sum2 < sum1);
                    wg_clenshaw_v[l] = u_val;
                    wg_clenshaw_u[l] = sum2;
                    carry = c1 + c2;
                }
                if (carry > 0u && active_limbs < max_limbs) {
                    wg_clenshaw_v[active_limbs] = 0u;
                    wg_clenshaw_u[active_limbs] = carry;
                    active_limbs++;
                }

                if (net_neg > 0u) {
                    var borrow = net_neg;
                    for (var l = 0u; l < active_limbs; l++) {
                        if (borrow == 0u) { break; }
                        let u_val = wg_clenshaw_u[l];
                        let diff = u_val - borrow;
                        borrow = select(0u, 1u, u_val < borrow);
                        wg_clenshaw_u[l] = diff;
                    }
                }
            }
        }
    }
    workgroupBarrier();

    for (var l = thread_idx; l < LIMB_COUNT; l += 256u) {
        if (l < 128u) {
            HEAP[${r} + l] = wg_clenshaw_u[l];
        } else {
            HEAP[${r} + l] = 0u;
        }
    }
    workgroupBarrier();
`}},Qt=class extends R{constructor(){super(`mwn_golden_divide`),this.is_intra_op_parallel=!0}getResources(e={}){return{bindings:[{name:`input_a`,type:`storage`,access:`read`,dataType:`array<u32>`,role:`input`,size:1},{name:`input_b`,type:`storage`,access:`read`,dataType:`array<u32>`,role:`input`,size:1},{name:`output_mwn`,type:`storage`,access:`read_write`,dataType:`array<u32>`,role:`output`,size:1}],uniforms:[{name:`maxBins`,type:`uniform`,access:`read`,dataType:`u32`,role:`uniform`},{name:`ordinal_mode`,type:`uniform`,access:`read`,dataType:`u32`,role:`uniform`},{name:`return_remainder`,type:`uniform`,access:`read`,dataType:`u32`,role:`uniform`}],workgroup_vars:[{name:`wg_gdiv_u`,type:`array<u32, 32>`},{name:`wg_gdiv_v`,type:`array<u32, 32>`},{name:`wg_gdiv_r`,type:`array<u32, 32>`},{name:`wg_gdiv_q`,type:`array<u32, 32>`}]}}getExecutionWGSL(e,t={}){let n=e.get(`input_a`),r=e.get(`input_b`),i=e.get(`output_mwn`),a=e.get(`maxBins`),o=e.get(`ordinal_mode`),s=e.get(`return_remainder`),c=e.get(`scratch_heap_ptr`);return`
    let MAX_BINS_VAL = ${a};
    let ORDINAL_MODE = ${o};
    let RETURN_REM = ${s};
    let max_limbs = min(LIMB_COUNT, 32u);

    let q_fib_weights_ptr = ${c};
    let t_act_ptr = ${c} + MAX_BINS_VAL + 4u;
    let t_table_ptr = t_act_ptr + (MAX_BINS_VAL + 4u);

    let a_is_mwn = (ORDINAL_MODE == 0u || ORDINAL_MODE == 2u);
    let b_is_mwn = (ORDINAL_MODE == 0u || ORDINAL_MODE == 4u);

    // Parallel initialize SRAM registers (directly loading A and/or B if already MWN!)
    for (var l = thread_idx; l < 32u; l += 256u) {
        wg_gdiv_r[l] = select(0u, HEAP[${n} + l], a_is_mwn && l < max_limbs);
        wg_gdiv_u[l] = select(0u, HEAP[${r} + l], b_is_mwn && l < max_limbs);
        wg_gdiv_v[l] = 0u;
        wg_gdiv_q[l] = 0u;
    }
    for (var s = thread_idx; s < MAX_BINS_VAL + 4u; s += 256u) {
        HEAP[q_fib_weights_ptr + s] = 0u;
    }
    workgroupBarrier();

    if (thread_idx == 0u) {
        // -----------------------------------------------------------------
        // STAGE 1: Materialize Dividend R (wg_gdiv_r) and Divisor D (wg_gdiv_u)
        // ONLY if they were passed in GMT/Ordinal form! If already MWN, 0 work!
        // -----------------------------------------------------------------
        if (!a_is_mwn) {
            if (ORDINAL_MODE == 1u) {
                var max_sa = 0u;
                let na = min(HEAP[${n}], MAX_BINS_VAL);
                for (var idx = 0u; idx < na; idx++) {
                    let ord = HEAP[${n} + 1u + idx];
                    if (ord < MAX_BINS_VAL) {
                        HEAP[q_fib_weights_ptr + ord] += 1u;
                        max_sa = max(max_sa, ord);
                    }
                }
                if (max_sa >= 1u) {
                    var act_a = 1u;
                    for (var step = 0u; step < max_sa; step++) {
                        let s = max_sa - step;
                        var carry = HEAP[q_fib_weights_ptr + s];
                        HEAP[q_fib_weights_ptr + s] = 0u;
                        for (var l = 0u; l < act_a; l++) {
                            let u_val = wg_gdiv_r[l];
                            let v_val = wg_gdiv_v[l];
                            let sum1 = u_val + v_val;
                            let c1 = select(0u, 1u, sum1 < u_val);
                            let sum2 = sum1 + carry;
                            let c2 = select(0u, 1u, sum2 < sum1);
                            wg_gdiv_v[l] = u_val;
                            wg_gdiv_r[l] = sum2;
                            carry = c1 + c2;
                        }
                        if (carry > 0u && act_a < max_limbs) {
                            wg_gdiv_v[act_a] = 0u;
                            wg_gdiv_r[act_a] = carry;
                            act_a++;
                        }
                    }
                    for (var l = 0u; l < act_a; l++) {
                        wg_gdiv_v[l] = 0u;
                    }
                }
            } else {
                // Packed GMT ordinals for A (ORDINAL_MODE == 3u or 4u)
                var top_wa = 0u;
                var has_a = false;
                for (var w = 0u; w < max_limbs; w++) {
                    let wa = HEAP[${n} + w];
                    wg_gdiv_q[w] = wa;
                    if (wa != 0u) { top_wa = w; has_a = true; }
                }
                if (has_a) {
                    let max_sa = top_wa * 32u + firstLeadingBit(wg_gdiv_q[top_wa]);
                    if (max_sa >= 1u) {
                        var act_a = 1u;
                        for (var step = 0u; step < max_sa; step++) {
                            let s = max_sa - step;
                            var carry = (wg_gdiv_q[s / 32u] >> (s % 32u)) & 1u;
                            for (var l = 0u; l < act_a; l++) {
                                let u_val = wg_gdiv_r[l];
                                let v_val = wg_gdiv_v[l];
                                let sum1 = u_val + v_val;
                                let c1 = select(0u, 1u, sum1 < u_val);
                                let sum2 = sum1 + carry;
                                let c2 = select(0u, 1u, sum2 < sum1);
                                wg_gdiv_v[l] = u_val;
                                wg_gdiv_r[l] = sum2;
                                carry = c1 + c2;
                            }
                            if (carry > 0u && act_a < max_limbs) {
                                wg_gdiv_v[act_a] = 0u;
                                wg_gdiv_r[act_a] = carry;
                                act_a++;
                            }
                        }
                    }
                    for (var w = 0u; w < max_limbs; w++) {
                        wg_gdiv_q[w] = 0u;
                        wg_gdiv_v[w] = 0u;
                    }
                }
            }
        }

        // Materialize Divisor D into wg_gdiv_u ONLY if B is not already MWN
        var d_limbs = max_limbs;
        if (!b_is_mwn) {
            d_limbs = 0u;
            if (ORDINAL_MODE == 1u) {
                var max_sb = 0u;
                let nb = min(HEAP[${r}], MAX_BINS_VAL);
                for (var idx = 0u; idx < nb; idx++) {
                    let ord = HEAP[${r} + 1u + idx];
                    if (ord < MAX_BINS_VAL) {
                        HEAP[q_fib_weights_ptr + ord] += 1u;
                        max_sb = max(max_sb, ord);
                    }
                }
                if (max_sb >= 1u) {
                    var act_b = 1u;
                    for (var step = 0u; step < max_sb; step++) {
                        let s = max_sb - step;
                        var carry = HEAP[q_fib_weights_ptr + s];
                        HEAP[q_fib_weights_ptr + s] = 0u;
                        for (var l = 0u; l < act_b; l++) {
                            let u_val = wg_gdiv_u[l];
                            let v_val = wg_gdiv_v[l];
                            let sum1 = u_val + v_val;
                            let c1 = select(0u, 1u, sum1 < u_val);
                            let sum2 = sum1 + carry;
                            let c2 = select(0u, 1u, sum2 < sum1);
                            wg_gdiv_v[l] = u_val;
                            wg_gdiv_u[l] = sum2;
                            carry = c1 + c2;
                        }
                        if (carry > 0u && act_b < max_limbs) {
                            wg_gdiv_v[act_b] = 0u;
                            wg_gdiv_u[act_b] = carry;
                            act_b++;
                        }
                    }
                    d_limbs = act_b;
                }
            } else {
                // Direct SRAM bit-test Clenshaw on packed input_b (ORDINAL_MODE == 2u or 3u)
                var top_wb = 0u;
                var has_b = false;
                for (var w = 0u; w < max_limbs; w++) {
                    let wb = HEAP[${r} + w];
                    wg_gdiv_q[w] = wb;
                    if (wb != 0u) { top_wb = w; has_b = true; }
                }
                if (has_b) {
                    let max_sb = top_wb * 32u + firstLeadingBit(wg_gdiv_q[top_wb]);
                    if (max_sb >= 1u) {
                        var act_b = 1u;
                        for (var step = 0u; step < max_sb; step++) {
                            let s = max_sb - step;
                            var carry = (wg_gdiv_q[s / 32u] >> (s % 32u)) & 1u;
                            for (var l = 0u; l < act_b; l++) {
                                let u_val = wg_gdiv_u[l];
                                let v_val = wg_gdiv_v[l];
                                let sum1 = u_val + v_val;
                                let c1 = select(0u, 1u, sum1 < u_val);
                                let sum2 = sum1 + carry;
                                let c2 = select(0u, 1u, sum2 < sum1);
                                wg_gdiv_v[l] = u_val;
                                wg_gdiv_u[l] = sum2;
                                carry = c1 + c2;
                            }
                            if (carry > 0u && act_b < max_limbs) {
                                wg_gdiv_v[act_b] = 0u;
                                wg_gdiv_u[act_b] = carry;
                                act_b++;
                            }
                        }
                        d_limbs = act_b;
                    }
                    for (var w = 0u; w < max_limbs; w++) {
                        wg_gdiv_q[w] = 0u;
                    }
                }
            }
        }

        while (d_limbs > 0u && wg_gdiv_u[d_limbs - 1u] == 0u) {
            d_limbs--;
        }
        var r_limbs = max_limbs;
        while (r_limbs > 0u && wg_gdiv_r[r_limbs - 1u] == 0u) {
            r_limbs--;
        }

        if (d_limbs > 0u && r_limbs >= d_limbs) {
            let bit_len_d = (d_limbs - 1u) * 32u + firstLeadingBit(wg_gdiv_u[d_limbs - 1u]) + 1u;
            let bit_len_r0 = (r_limbs - 1u) * 32u + firstLeadingBit(wg_gdiv_r[r_limbs - 1u]) + 1u;

            if (bit_len_r0 >= bit_len_d) {
                // -----------------------------------------------------------------
                // STAGE 2: Build ONLY Shifted-Divisor Table T[m] = D * F_m
                // Keep T[m-1] in wg_gdiv_q and T[m-2] in wg_gdiv_v (on-chip SRAM)
                // so each step only does 1 HEAP store per active limb and 0 HEAP loads!
                // -----------------------------------------------------------------
                let max_k = min((((bit_len_r0 - bit_len_d + 1u) * 1475u) >> 10u) + 3u, MAX_BINS_VAL - 2u);

                HEAP[t_act_ptr + 0u] = 0u;
                HEAP[t_act_ptr + 1u] = d_limbs;
                HEAP[t_act_ptr + 2u] = d_limbs;
                for (var l = 0u; l < d_limbs; l++) {
                    let d_word = wg_gdiv_u[l];
                    wg_gdiv_v[l] = d_word; // T[1]
                    wg_gdiv_q[l] = d_word; // T[2]
                    HEAP[t_table_ptr + max_limbs + l] = d_word;
                    HEAP[t_table_ptr + 2u * max_limbs + l] = d_word;
                }

                var t_act = d_limbs;
                for (var m = 3u; m <= max_k + 1u; m++) {
                    let t_m = t_table_ptr + m * max_limbs;
                    var c_t = 0u;
                    for (var l = 0u; l < t_act; l++) {
                        let a_w = wg_gdiv_q[l]; // T[m-1] in SRAM
                        let b_w = wg_gdiv_v[l]; // T[m-2] in SRAM
                        let s1 = a_w + b_w;
                        let c1 = select(0u, 1u, s1 < a_w);
                        let s2 = s1 + c_t;
                        let c2 = select(0u, 1u, s2 < s1);
                        wg_gdiv_v[l] = a_w;
                        wg_gdiv_q[l] = s2;
                        HEAP[t_m + l] = s2;
                        c_t = c1 + c2;
                    }
                    if (c_t > 0u && t_act < max_limbs) {
                        wg_gdiv_v[t_act] = 0u;
                        wg_gdiv_q[t_act] = c_t;
                        HEAP[t_m + t_act] = c_t;
                        t_act++;
                    }
                    HEAP[t_act_ptr + m] = t_act;
                }

                // Clear wg_gdiv_q and wg_gdiv_v for Stage 3/4
                for (var l = 0u; l < t_act; l++) {
                    wg_gdiv_q[l] = 0u;
                    wg_gdiv_v[l] = 0u;
                }

                // -----------------------------------------------------------------
                // STAGE 3: MSB-Jump Golden Lucas Shift-and-Subtract Loop
                // Records discovered Lucas ordinals k in O(1) via L_k = F_{k+1} + F_{k-1}
                // (with L_1 = F_2) into q_fib_weights_ptr!
                // -----------------------------------------------------------------
                var prev_max_k = max_k;
                var max_q_fib_ord = 0u;

                for (var iter = 0u; iter < MAX_BINS_VAL; iter++) {
                    while (r_limbs > 0u && wg_gdiv_r[r_limbs - 1u] == 0u) {
                        r_limbs--;
                    }
                    if (r_limbs < d_limbs) { break; }

                    if (r_limbs == d_limbs) {
                        var r_ge_d = true;
                        for (var idx = 0u; idx < d_limbs; idx++) {
                            let l = d_limbs - 1u - idx;
                            let rv = wg_gdiv_r[l];
                            let dv = wg_gdiv_u[l];
                            if (rv < dv) { r_ge_d = false; break; }
                            if (rv > dv) { break; }
                        }
                        if (!r_ge_d) { break; }
                    }

                    let bit_len_r = (r_limbs - 1u) * 32u + firstLeadingBit(wg_gdiv_r[r_limbs - 1u]) + 1u;
                    let bit_diff = select(0u, bit_len_r - bit_len_d, bit_len_r > bit_len_d);
                    var k_est = min((((bit_diff + 1u) * 1475u) >> 10u) + 2u, prev_max_k);
                    if (k_est == 0u) { k_est = 1u; }

                    var matched = false;
                    for (var step_k = 0u; step_k < k_est; step_k++) {
                        let k = k_est - step_k;

                        var cand_limbs = 0u;
                        var cand_leq_r = true;

                        if (k == 1u) {
                            cand_limbs = d_limbs;
                            for (var l = 0u; l < d_limbs; l++) {
                                wg_gdiv_v[l] = wg_gdiv_u[l];
                            }
                        } else {
                            let act_kp1 = HEAP[t_act_ptr + k + 1u];
                            let act_km1 = HEAP[t_act_ptr + k - 1u];
                            if (act_kp1 > r_limbs) {
                                cand_leq_r = false;
                            } else {
                                let t_kp1 = t_table_ptr + (k + 1u) * max_limbs;
                                let t_km1 = t_table_ptr + (k - 1u) * max_limbs;
                                let top_l = r_limbs - 1u;
                                let top_a = select(0u, HEAP[t_kp1 + top_l], top_l < act_kp1);
                                let top_b = select(0u, HEAP[t_km1 + top_l], top_l < act_km1);
                                let top_r = wg_gdiv_r[top_l];
                                if (top_a > top_r || (top_a + top_b < top_a) || (top_a + top_b > top_r)) {
                                    cand_leq_r = false;
                                } else {
                                    var c_cand = 0u;
                                    for (var l = 0u; l < act_kp1; l++) {
                                        let a_w = HEAP[t_kp1 + l];
                                        let b_w = select(0u, HEAP[t_km1 + l], l < act_km1);
                                        let s1 = a_w + b_w;
                                        let c1 = select(0u, 1u, s1 < a_w);
                                        let s2 = s1 + c_cand;
                                        let c2 = select(0u, 1u, s2 < s1);
                                        wg_gdiv_v[l] = s2;
                                        c_cand = c1 + c2;
                                    }
                                    cand_limbs = act_kp1;
                                    if (c_cand > 0u) {
                                        if (cand_limbs >= r_limbs) {
                                            cand_leq_r = false;
                                        } else {
                                            wg_gdiv_v[cand_limbs] = c_cand;
                                            cand_limbs++;
                                        }
                                    }
                                }
                            }
                        }

                        if (cand_leq_r && cand_limbs == r_limbs) {
                            for (var idx = 0u; idx < r_limbs; idx++) {
                                let l = r_limbs - 1u - idx;
                                let rv = wg_gdiv_r[l];
                                let cv = wg_gdiv_v[l];
                                if (cv > rv) {
                                    cand_leq_r = false;
                                    break;
                                } else if (cv < rv) {
                                    break;
                                }
                            }
                        }

                        if (cand_leq_r) {
                            // Subtract R -= Cand across r_limbs
                            var borrow = 0u;
                            for (var l = 0u; l < r_limbs; l++) {
                                let rv = wg_gdiv_r[l];
                                let cv = select(0u, wg_gdiv_v[l], l < cand_limbs);
                                let d1 = rv - cv;
                                let b1 = select(0u, 1u, d1 > rv);
                                let d2 = d1 - borrow;
                                let b2 = select(0u, 1u, d2 > d1);
                                wg_gdiv_r[l] = d2;
                                borrow = b1 + b2;
                            }

                            // O(1) Quotient Lucas-Ordinal Recording: L_k = F_{k+1} + F_{k-1} (L_1 = F_2)
                            if (k == 1u) {
                                HEAP[q_fib_weights_ptr + 2u] += 1u;
                                max_q_fib_ord = max(max_q_fib_ord, 2u);
                            } else {
                                HEAP[q_fib_weights_ptr + k + 1u] += 1u;
                                HEAP[q_fib_weights_ptr + k - 1u] += 1u;
                                max_q_fib_ord = max(max_q_fib_ord, k + 1u);
                            }

                            prev_max_k = k;
                            matched = true;
                            break;
                        }
                    }

                    if (!matched) { break; }
                }

                // -----------------------------------------------------------------
                // STAGE 4: Materialize Quotient Q via Single Active-Limb Clenshaw Pass
                // -----------------------------------------------------------------
                if (RETURN_REM == 0u && max_q_fib_ord >= 1u) {
                    for (var l = 0u; l < max_limbs; l++) {
                        wg_gdiv_v[l] = 0u;
                        wg_gdiv_q[l] = 0u;
                    }
                    var act_q = 1u;
                    for (var step = 0u; step < max_q_fib_ord; step++) {
                        let s = max_q_fib_ord - step;
                        var carry = HEAP[q_fib_weights_ptr + s];
                        for (var l = 0u; l < act_q; l++) {
                            let u_val = wg_gdiv_q[l];
                            let v_val = wg_gdiv_v[l];
                            let sum1 = u_val + v_val;
                            let c1 = select(0u, 1u, sum1 < u_val);
                            let sum2 = sum1 + carry;
                            let c2 = select(0u, 1u, sum2 < sum1);
                            wg_gdiv_v[l] = u_val;
                            wg_gdiv_q[l] = sum2;
                            carry = c1 + c2;
                        }
                        if (carry > 0u && act_q < max_limbs) {
                            wg_gdiv_v[act_q] = 0u;
                            wg_gdiv_q[act_q] = carry;
                            act_q++;
                        }
                    }
                }
            }
        }
    }
    workgroupBarrier();

    // Parallel copy Quotient (or Remainder) from SRAM to output MWN buffer
    for (var l = thread_idx; l < LIMB_COUNT; l += 256u) {
        if (l < 32u) {
            HEAP[${i} + l] = select(wg_gdiv_q[l], wg_gdiv_r[l], RETURN_REM == 1u);
        } else {
            HEAP[${i} + l] = 0u;
        }
    }
    workgroupBarrier();
`}},$t=class extends R{constructor(){super(`MWNDivideProcess`),this.is_intra_op_parallel=!0}getResources(e){return this.size=e&&e.size?e.size:1,{bindings:[{name:`input_0`,role:`input`,access:`read`,dataType:`array<u32>`,is_batched:!0,size:this.size},{name:`input_1`,role:`input`,access:`read`,dataType:`array<u32>`,is_batched:!0,size:this.size},{name:`output_0`,role:`output`,access:`read_write`,dataType:`array<u32>`,is_batched:!0,size:this.size}],libs:[`mwn_divide.wgsl`]}}getExecutionWGSL(e){let t=e.get(`scratch_ptr`),n=(e,n,r)=>`
            if (thread_idx == 0u) {
                let rem_ptr = ${t};
                mwn_divide(${e}, ${n}, ${r}, rem_ptr);
            }
            workgroupBarrier();
        `;return this.size>1?`
        for (var elem_idx = 0u; elem_idx < ${this.size}u; elem_idx = elem_idx + 1u) {
            let offset_A = ${e.get(`input_0`)} + elem_idx * LIMB_COUNT;
            let offset_B = ${e.get(`input_1`)} + elem_idx * LIMB_COUNT;
            let offset_Out = ${e.get(`output_0`)} + elem_idx * LIMB_COUNT;
            ${n(`offset_A`,`offset_B`,`offset_Out`)}
        }
`:`
        let offset_A = ${e.get(`input_0`)};
        let offset_B = ${e.get(`input_1`)};
        let offset_Out = ${e.get(`output_0`)};
        ${n(`offset_A`,`offset_B`,`offset_Out`)}
`}},en=class extends R{constructor(){super(`mwn_adic`),this.is_intra_op_parallel=!0}getResources(e={}){let t=e.ordinal_mode||0,n=e.maxBins||1024,r=e.limbCount||Math.max(1,Math.ceil(n/32));return{libs:[`mwn_adic.wgsl`],bindings:[{name:`input_a`,type:`storage`,access:`read`,dataType:`array<u32>`,role:`input`,size:t===3?Math.max(1,Math.ceil(n/r)):1},{name:`output_mwn`,type:`storage`,access:`read_write`,dataType:`array<u32>`,role:`output`,size:1}],uniforms:[{name:`base_val`,type:`uniform`,access:`read`,dataType:`u32`,role:`uniform`},{name:`num_digits`,type:`uniform`,access:`read`,dataType:`u32`,role:`uniform`},{name:`ordinal_mode`,type:`uniform`,access:`read`,dataType:`u32`,role:`uniform`},{name:`k_base`,type:`uniform`,access:`read`,dataType:`u32`,role:`uniform`},{name:`maxBins`,type:`uniform`,access:`read`,dataType:`u32`,role:`uniform`}],workgroup_vars:[{name:`wg_adic_carry`,type:`array<u32, 32>`}]}}getExecutionWGSL(e,t={}){let n=e.get(`input_a`),r=e.get(`output_mwn`);return`
    let B = max(${e.get(`base_val`)}, 2u);
    let D = clamp(${e.get(`num_digits`)}, 1u, min(LIMB_COUNT, 32u));
    let MODE = ${e.get(`ordinal_mode`)};
    let K_BASE = ${e.get(`k_base`)};
    let MAX_BINS = max(${e.get(`maxBins`)}, LIMB_COUNT * 32u);
    let atomic_digits_ptr = ${e.get(`scratch_atomic_ptr`)};

    // Super-digit radix packing S = B^pack_m <= 65535
    let sr = adic_compute_super_radix(B, D);
    let S = sr.x;
    let pack_m = sr.y;
    let SD = (D + pack_m - 1u) / pack_m;
    let mod_s_u32 = adic_pow_fits_u32(S, SD);
    let pi_fk_u32 = adic_pisano_period_fk_u32(K_BASE, B, D);

    // STAGE 1: Parallel clear of atomic digit accumulators and workgroup carries
    if (thread_idx < 32u) {
        atomicStore(&SCRATCH_BUFFER[atomic_digits_ptr + thread_idx], 0u);
        wg_adic_carry[thread_idx] = 0u;
    }
    workgroupBarrier();

    // STAGE 2: Register-Resident Parallel Homomorphic Projection in Super-Base S
    var local_acc = adic_zero();
    var has_contrib = false;

    if (MODE == 0u) {
        for (var t = thread_idx; t < LIMB_COUNT; t += 256u) {
            let w_t = HEAP[${n} + t];
            if (w_t != 0u) {
                let term = adic_limb_super_digits(w_t, t, S, SD, mod_s_u32);
                local_acc = adic_add(local_acc, term, S, SD);
                has_contrib = true;
            }
        }
    } else {
        var loop_limit = 0u;
        if (MODE == 1u) {
            loop_limit = HEAP[${n}];
        } else if (MODE == 2u) {
            loop_limit = LIMB_COUNT * 32u;
        } else {
            loop_limit = MAX_BINS;
        }

        for (var iter = thread_idx; iter < loop_limit; iter += 256u) {
            var ord_r = 0u;
            var raw_w = 0;
            if (MODE == 1u) {
                ord_r = HEAP[${n} + 1u + iter];
                raw_w = select(0, 1, ord_r >= 1u);
            } else if (MODE == 2u) {
                if (iter >= 1u) {
                    let word = HEAP[${n} + (iter >> 5u)];
                    if (((word >> (iter & 31u)) & 1u) == 1u) {
                        ord_r = iter;
                        raw_w = 1;
                    }
                }
            } else {
                if (iter >= 1u) {
                    raw_w = bitcast<i32>(HEAP[${n} + iter]);
                    ord_r = iter;
                }
            }

            if (raw_w != 0 && ord_r >= 1u) {
                if (K_BASE < 3u || adic_fk_valuation_lb(ord_r, K_BASE, B) < D) {
                    let fib_d = adic_fib_super_digits(ord_r, S, SD, mod_s_u32, pi_fk_u32);
                    let abs_w = u32(select(-raw_w, raw_w, raw_w > 0));
                    var term = fib_d;
                    if (abs_w > 1u) {
                        term = adic_mul(fib_d, adic_from_u32(abs_w, S, SD), S, SD);
                    }
                    if (raw_w < 0) {
                        term = adic_neg(term, S, SD);
                    }
                    local_acc = adic_add(local_acc, term, S, SD);
                    has_contrib = true;
                }
            }
        }
    }

    // Unpack super-digits S = B^pack_m into base-B digits and flush once per thread
    if (has_contrib) {
        var out_idx = 0u;
        for (var k = 0u; k < SD; k = k + 1u) {
            var sv = local_acc.d[k];
            for (var sub = 0u; sub < pack_m; sub = sub + 1u) {
                if (out_idx >= D) {
                    break;
                }
                let dig = sv % B;
                sv = sv / B;
                if (dig > 0u) {
                    atomicAdd(&SCRATCH_BUFFER[atomic_digits_ptr + out_idx], dig);
                }
                out_idx = out_idx + 1u;
            }
        }
    }
    workgroupBarrier();

    // STAGE 3: Single-Pass Overflow-Safe Parallel Prefix Carry Resolution & Output Write
    if (thread_idx < D) {
        wg_adic_carry[thread_idx] = atomicLoad(&SCRATCH_BUFFER[atomic_digits_ptr + thread_idx]);
    }
    workgroupBarrier();

    for (var l = thread_idx; l < LIMB_COUNT; l += 256u) {
        if (l < D) {
            var c = 0u;
            for (var k = 0u; k < l; k = k + 1u) {
                let sum_k = adic_add_u64(vec2<u32>(wg_adic_carry[k], 0u), vec2<u32>(c, 0u));
                c = adic_divrem_u64_u32(sum_k, B).x;
            }
            let sum_l = adic_add_u64(vec2<u32>(wg_adic_carry[l], 0u), vec2<u32>(c, 0u));
            HEAP[${r} + l] = adic_divrem_u64_u32(sum_l, B).y;
        } else {
            HEAP[${r} + l] = 0u;
        }
    }
`}},tn=class extends R{constructor(){super(`mwn_pisano_mod`),this.is_intra_op_parallel=!0}getResources(e={}){let t=e.m_base||5,n=e.limbCount||8,r=Math.max(e.maxBins||n*32||1024,t+2),i=(e.ordinal_mode||0)===3?Math.max(1,Math.ceil(r/n)):1,a=Math.max(1,Math.ceil(r/n));return{libs:[`mwn_adic.wgsl`],bindings:[{name:`input_a`,type:`storage`,access:`read`,dataType:`array<u32>`,role:`input`,size:i},{name:`output_spectrum`,type:`storage`,access:`read_write`,dataType:`array<u32>`,role:`output`,size:a}],uniforms:[{name:`m_base`,type:`uniform`,access:`read`,dataType:`u32`,role:`uniform`},{name:`ordinal_mode`,type:`uniform`,access:`read`,dataType:`u32`,role:`uniform`},{name:`maxBins`,type:`uniform`,access:`read`,dataType:`u32`,role:`uniform`}],workgroup_vars:[]}}getExecutionWGSL(e,t={}){let n=e.get(`input_a`),r=e.get(`output_spectrum`),i=e.get(`m_base`),a=e.get(`ordinal_mode`),o=e.get(`maxBins`),s=e.get(`scratch_atomic_ptr`);return`
    let M = max(${i}, 3u);
    let MODE = ${a};
    let MAX_BINS = max(${o}, M + 2u);
    let is_odd = (M & 1u) == 1u;
    let P = select(2u * M, 4u * M, is_odd);

    let atomic_z_ptr = ${s};
    let atomic_weights_ptr = ${s} + 4u;

    // STAGE 1: Parallel clear of atomic accumulators across all 256 threads
    if (thread_idx < 4u) {
        atomicStore(&SCRATCH_BUFFER[atomic_z_ptr + thread_idx], 0u);
    }
    for (var s = thread_idx; s < MAX_BINS; s += 256u) {
        atomicStore(&SCRATCH_BUFFER[atomic_weights_ptr + s], 0u);
    }
    workgroupBarrier();

    // STAGE 2A: Parallel O(log t) limb-wise reduction n mod P across threads t < LIMB_COUNT (MODE == 0)
    if (MODE == 0u) {
        var local_z = 0u;
        for (var t = thread_idx; t < LIMB_COUNT; t += 256u) {
            let w_t = HEAP[${n} + t];
            let rem_t = mwn_limb_mod_u32(w_t, t, P);
            if (rem_t > 0u) {
                local_z = adic_add_mod_u32(local_z, rem_t, P);
            }
        }
        if (local_z > 0u) {
            atomicAdd(&SCRATCH_BUFFER[atomic_z_ptr], local_z);
        }
    }
    workgroupBarrier();

    // STAGE 2B: Parallel Pisano Reflection into Golden Ordinal Spectrum (Zero O(M) Barrier Loops)
    if (MODE == 0u) {
        let z = atomicLoad(&SCRATCH_BUFFER[atomic_z_ptr]) % P;
        let refl = mwn_pisano_reflect_z(z, M);
        let r_raw = refl.x;
        let sign_pos = refl.y;

        if (r_raw > 0u) {
            if (sign_pos == 1u) {
                if (thread_idx == (r_raw & 255u)) {
                    atomicAdd(&SCRATCH_BUFFER[atomic_weights_ptr + r_raw], 1u);
                }
            } else {
                let r = select(r_raw, 2u, r_raw == 1u);
                if (r < M) {
                    let diff = M - r;
                    let num_terms = diff / 2u;
                    for (var k = thread_idx; k < num_terms; k += 256u) {
                        let ord = M - 1u - 2u * k;
                        atomicAdd(&SCRATCH_BUFFER[atomic_weights_ptr + ord], 1u);
                    }
                    if (((diff & 1u) == 1u) && (r > 1u)) {
                        let rem_ord = r - 1u;
                        if (thread_idx == (rem_ord & 255u)) {
                            atomicAdd(&SCRATCH_BUFFER[atomic_weights_ptr + rem_ord], 1u);
                        }
                    }
                }
            }
        }
    } else if (MODE == 1u) {
        // Sparse ordinal list: O(1) reflection per ordinal via F_M - F_r = (+1)*F_M + (-1)*F_r
        let count_roots = HEAP[${n}];
        for (var idx = thread_idx; idx < count_roots; idx += 256u) {
            let root_n = HEAP[${n} + 1u + idx];
            let z = root_n % P;
            let refl = mwn_pisano_reflect_z(z, M);
            let r_raw = refl.x;
            let sign_pos = refl.y;
            if (r_raw > 0u) {
                if (sign_pos == 1u) {
                    atomicAdd(&SCRATCH_BUFFER[atomic_weights_ptr + r_raw], 1u);
                } else {
                    atomicAdd(&SCRATCH_BUFFER[atomic_weights_ptr + M], 1u);
                    atomicAdd(&SCRATCH_BUFFER[atomic_weights_ptr + r_raw], 0xFFFFFFFFu);
                }
            }
        }
    } else if (MODE == 2u) {
        // Bit-packed Fibonacci ordinals: O(1) reflection per active bit
        let total_bits = LIMB_COUNT * 32u;
        for (var s = thread_idx; s < total_bits; s += 256u) {
            if (s >= 1u) {
                let word = HEAP[${n} + (s / 32u)];
                if (((word >> (s % 32u)) & 1u) == 1u) {
                    let z = s % P;
                    let refl = mwn_pisano_reflect_z(z, M);
                    let r_raw = refl.x;
                    let sign_pos = refl.y;
                    if (r_raw > 0u) {
                        if (sign_pos == 1u) {
                            atomicAdd(&SCRATCH_BUFFER[atomic_weights_ptr + r_raw], 1u);
                        } else {
                            atomicAdd(&SCRATCH_BUFFER[atomic_weights_ptr + M], 1u);
                            atomicAdd(&SCRATCH_BUFFER[atomic_weights_ptr + r_raw], 0xFFFFFFFFu);
                        }
                    }
                }
            }
        }
    } else {
        // MODE == 3u: Signed Golden ordinal weight spectrum w_s * F_s
        for (var s = thread_idx; s < MAX_BINS; s += 256u) {
            if (s >= 1u) {
                let raw_w = bitcast<i32>(HEAP[${n} + s]);
                if (raw_w != 0) {
                    let abs_w = u32(select(-raw_w, raw_w, raw_w > 0));
                    let z = s % P;
                    let refl = mwn_pisano_reflect_z(z, M);
                    let r_raw = refl.x;
                    let sign_pos = refl.y;
                    if (r_raw > 0u) {
                        let eff_pos = select(1u - sign_pos, sign_pos, raw_w > 0);
                        if (eff_pos == 1u) {
                            atomicAdd(&SCRATCH_BUFFER[atomic_weights_ptr + r_raw], abs_w);
                        } else {
                            atomicAdd(&SCRATCH_BUFFER[atomic_weights_ptr + M], abs_w);
                            atomicAdd(&SCRATCH_BUFFER[atomic_weights_ptr + r_raw], 0u - abs_w);
                        }
                    }
                }
            }
        }
    }
    workgroupBarrier();

    // STAGE 3: Direct parallel write of Golden Ordinal Spectrum to HEAP (materialization decoupled)
    for (var s = thread_idx; s < MAX_BINS; s += 256u) {
        HEAP[${r} + s] = atomicLoad(&SCRATCH_BUFFER[atomic_weights_ptr + s]);
    }
`}},nn=class{constructor(e={}){this.precision=e.precision||64,this.ONE=1n<<BigInt(this.precision),this.TWO=2n<<BigInt(this.precision),this.PHI_FIXED=null,this.LOG2_PHI_FIXED=null,this.C_QBITS_OFFSET_FIXED=null,this.LN_PHI_FIXED=this.div(this.fromInt(9848),this.fromInt(20465)),this._precomputeConstants()}_precomputeConstants(){this.PRECOMPUTED_ROOTS_OF_2=[];let e=this.TWO;for(let t=0;t<this.precision;t++)e=this.sqrt(e),this.PRECOMPUTED_ROOTS_OF_2.push(e)}fromInt(e){return BigInt(e)<<BigInt(this.precision)}toInt(e){return e>>BigInt(this.precision)}fromString(e){return this.fromInt(BigInt(e))}toString(e,t=10){if(t!==10)throw Error(`toString for non-base10 not implemented in AFP.`);let n=e<0n?`-`:``,r=e<0n?-e:e,i=this.toInt(r),a=r&this.ONE-1n,o=``,s=a;for(let e=0;e<10;e++){s*=10n;let e=this.toInt(s);o+=e,s-=this.fromInt(e)}return`${n}${i}.${o}`}add(e,t){return e+t}subtract(e,t){return e-t}multiply(e,t){let n=e*t;return n+(n>=0n?this.ONE>>1n:-(this.ONE>>1n))>>BigInt(this.precision)}div(e,t){if(t===0n)throw Error(`Division by zero.`);let n=e<<BigInt(this.precision);return(n+(n>=0n?t>>1n:-(t>>1n)))/t}sqrt(e){if(e<0n)throw Error(`Cannot compute square root of a negative number.`);if(e===0n)return 0n;let t=e,n;for(let r=0;r<100&&(n=t,t=t+this.div(e,t)>>1n,t!==n);r++);return t}log2(e){if(e<=0n)throw Error(`Log2 of non-positive number.`);let t=BigInt(e.toString(2).length-1-this.precision),n=this.div(e,1n<<t+BigInt(this.precision)),r=this.fromInt(t);for(let e=0;e<this.precision;e++)n=this.multiply(n,n),n>=this.TWO&&(n=this.div(n,this.TWO),r+=this.ONE>>BigInt(e+1));return r}pow2(e){let t=this.toInt(e),n=e&this.ONE-1n,r=this.ONE<<t;for(let e=0;e<this.precision;e++)n>>BigInt(this.precision-1-e)&1n&&(r=this.multiply(r,this.PRECOMPUTED_ROOTS_OF_2[e]));return r}pow(e,t){if(e<0n)throw Error(`pow with negative base not supported yet.`);let n=this.log2(e),r=this.multiply(n,t);return this.pow2(r)}setDefaultGoldenContext(e,t,n){return this.setGoldenContext(e,t,n)}setGoldenContext(e=null,t=null,n=null){if(e&&t)this.PHI_FIXED=this.div(this.fromInt(e),this.fromInt(t));else{let e=this.sqrt(this.fromInt(5n));this.PHI_FIXED=this.fromInt(1n)+e>>1n}if(this.LOG2_PHI_FIXED=this.log2(this.PHI_FIXED),this.INV_LOG2_PHI_FIXED=this.div(this.ONE,this.LOG2_PHI_FIXED),n){let e=this.fromInt(n),t=this.log2(e),r=this.multiply(t,this.INV_LOG2_PHI_FIXED);this.C_QBITS_OFFSET_FIXED=r&this.ONE-1n}else{let e=this.sqrt(this.fromInt(5n)),t=this.log2(e),n=this.multiply(t,this.INV_LOG2_PHI_FIXED),r=this.fromInt(2n)-n;this.C_QBITS_OFFSET_FIXED=r&this.ONE-1n}let r=10n,i=this.fromInt(r),a=this.fromInt(r-2n),o=this.add(this.gExp(i),this.gExp(a));return this.DELTA_FIXED=this.subtract(this.gLog(o),i),this.goldenDiscriminant=this.DELTA_FIXED,this}gLog(e){if(!this.PHI_FIXED)throw Error(`Golden context (Phi) not set.`);let t=this.log2(e),n=this.multiply(t,this.INV_LOG2_PHI_FIXED);return this.subtract(n,this.C_QBITS_OFFSET_FIXED)}gExp(e){if(!this.PHI_FIXED)throw Error(`Golden context (Phi) not set.`);let t=this.add(e,this.C_QBITS_OFFSET_FIXED);return this.pow(this.PHI_FIXED,t)}exp_via_phi(e){if(!this.LN_PHI_FIXED)throw Error(`ln(phi) not set.`);let t=this.div(e,this.LN_PHI_FIXED);return this.pow(this.PHI_FIXED,t)}};function rn(e=128){let t=new nn({precision:e});return t.setGoldenContext(),t.DELTA_FIXED}nn.deriveGoldenDiscriminant=rn,typeof window<`u`&&(window.AstrolargeFixedPointAdapter=nn,window.deriveGoldenDiscriminant=rn),typeof module<`u`&&module.exports&&(module.exports=nn,module.exports.deriveGoldenDiscriminant=rn),D.register(`PbaZeckendorfLookaheadProcess`,zt),D.register(`lucas_multiply_pipeline`,Gt),D.register(`LucasMultiplyPipelineProcess`,Gt),D.register(`lucas_divide_pipeline`,Kt),D.register(`LucasDividePipelineProcess`,Kt),D.register(`golden_matrix_transform`,qt),D.register(`GoldenMatrixTransformProcess`,qt),D.register(`lucas_matrix_transform`,Jt),D.register(`LucasMatrixTransformProcess`,Jt),D.register(`banded_lucas_multiply`,Yt),D.register(`BandedLucasMultiplyProcess`,Yt),D.register(`mwn_golden_multiply`,Xt),D.register(`MWNGoldenMultiplyProcess`,Xt),D.register(`golden_materialize`,Zt),D.register(`GoldenMaterializeProcess`,Zt),D.register(`mwn_golden_divide`,Qt),D.register(`MWNGoldenDivideProcess`,Qt),D.register(`MWNDivideProcess`,$t),D.register(`mwn_adic`,en),D.register(`MWNAdicProcess`,en),D.register(`mwn_pisano_mod`,tn),D.register(`MWNPisanoModProcess`,tn),D.register(`MWNAddProcess`,gt),D.register(`MWNMultiplyProcess`,_t),D.register(`MWNFPRoundProcess`,vt),D.register(`MWNFPFloorProcess`,yt),D.register(`MWNFPCeilProcess`,bt),D.register(`MWNFPMultiplyProcess`,xt),D.register(`MWNFPDivideProcess`,St),D.register(`MWNFPExp2Process`,Ct),D.register(`MWNFPLog2Process`,wt),D.register(`MWNMatMulProcess`,kt),D.register(`MWNSquareIdentitySProcess`,At),D.register(`PbaMatMulProcess`,Ft),D.register(`PbaReLUProcess`,It),D.register(`PbaAlgebraicSoftmaxProcess`,Lt),D.register(`PbaZeckendorfDivProcess`,Rt),D.register(`MWNMatrixAddScalarProcess`,jt),D.register(`MWNSubtractProcess`,Mt),D.register(`MWNTransposeProcess`,Nt),D.register(`MWNMinProcess`,Tt),D.register(`MWNMaxProcess`,Et),D.register(`MWNMsbProcess`,Dt),D.register(`MWNLsbProcess`,Ot),D.register(`GoldenDirtyToMWNProcess`,Bt),D.register(`Base2DirtyToMWNProcess`,Vt),D.register(`DirtyPbaLog2Process`,Ht),D.register(`PbaAddProcess`,Ut),D.register(`PbaMultiplyProcess`,Wt);var z=class{constructor(e){this.id=e}},an=class e{constructor(e={limbCount:8,fpBits:128}){this.nodes=[],this.nodeCounter=0,this.constants={},this.options=e,this.limbs_per_mwn=e.limbCount}_generateNodeId(e){return`${e}_${this.nodeCounter++}`}addNode(e,t,n={}){let r=this._generateNodeId(e),i=t.map(e=>this._resolveId(e));return this.nodes.push({id:r,process:e,inputs:i,outputs:`${r}_out`,params:n}),new z(`${r}_out`)}_resolveId(e){if(e instanceof z)return e.id;if(typeof e==`string`)return e;if(typeof e==`number`||typeof e==`bigint`){let t=`const_${this.nodeCounter++}`;return this.constants[t]=BigInt(e),t}if(Array.isArray(e)){let t=`const_tensor_${this.nodeCounter++}`;return this.constants[t]=e.map(e=>BigInt(e)),t}throw Error(`Invalid tensor input: ${typeof e}. Expected TensorRef, String, Number, or BigInt.`)}optimize(t,n={}){if(!n.treeShake)return this;let r=new Set,i=new Set,a=e=>this.nodes.find(t=>Array.isArray(t.outputs)?t.outputs.includes(e):typeof t.outputs==`string`?t.outputs===e:typeof t.outputs==`object`?Object.values(t.outputs).includes(e):!1),o=e=>{if(this.constants[e]){i.add(e);return}let t=a(e);if(t){if(r.has(t.id))return;r.add(t.id);let e=Array.isArray(t.inputs)?t.inputs:Object.values(t.inputs||{});for(let t of e)o(t)}};for(let e of t)o(e);let s=new e(this.options);s.nodes=this.nodes.filter(e=>r.has(e.id));for(let[e,t]of Object.entries(this.constants))i.has(e)&&(s.constants[e]=t);return s.nodeCounter=this.nodeCounter,s}add(e,t,n=1){let r=this._generateNodeId(`add`),i=this._resolveId(e),a=this._resolveId(t);return this.nodes.push({id:r,process:`MWNAddProcess`,inputs:[i,a],outputs:`${r}_out`,params:{size:n}}),new z(`${r}_out`)}subtract(e,t,n=1){let r=this._generateNodeId(`subtract`),i=this._resolveId(e),a=this._resolveId(t);return this.nodes.push({id:r,process:`MWNSubtractProcess`,inputs:[i,a],outputs:`${r}_out`,params:{size:n}}),new z(`${r}_out`)}mul(e,t,n=1){let r=this._generateNodeId(`mul`),i=this._resolveId(e),a=this._resolveId(t);return this.nodes.push({id:r,process:`MWNMultiplyProcess`,inputs:[i,a],outputs:`${r}_out`,params:{size:n}}),new z(`${r}_out`)}lucasMultiply(e,t,n={}){let r=this._generateNodeId(`lucasMultiply`),i=this._resolveId(e),a=this._resolveId(t),o=n.maxBins||this.options.limbCount*32||1024;return this.nodes.push({id:r,process:`lucas_multiply_pipeline`,inputs:[i,a],outputs:`${r}_out`,params:{maxBins:o,...n}}),new z(`${r}_out`)}lucasMul(e,t,n={}){return this.lucasMultiply(e,t,n)}pbaGoldenMul(e,t,n={}){return this.lucasMultiply(e,t,n)}legacyGMul(e,t,n={}){return this.lucasMultiply(e,t,n)}goldenMul(e,t,n={}){return this.mwnGoldenMultiply(e,t,n)}gMul(e,t,n={}){return this.mwnGoldenMultiply(e,t,n)}gmul(e,t,n={}){return this.mwnGoldenMultiply(e,t,n)}div(e,t,n=1){let r=this._generateNodeId(`div`),i=this._resolveId(e),a=this._resolveId(t);return this.nodes.push({id:r,process:`MWNDivideProcess`,inputs:[i,a],outputs:`${r}_out`,params:{size:n}}),new z(`${r}_out`)}lucasDivide(e,t,n={}){let r=this._generateNodeId(`lucasDivide`),i=this._resolveId(e),a=this._resolveId(t),o=n.maxBins||this.options.limbCount*32||1024;return this.nodes.push({id:r,process:`lucas_divide_pipeline`,inputs:[i,a],outputs:`${r}_out`,params:{maxBins:o,...n}}),new z(`${r}_out`)}lucasDiv(e,t,n={}){return this.lucasDivide(e,t,n)}pbaGoldenDiv(e,t,n={}){return this.lucasDivide(e,t,n)}legacyGDiv(e,t,n={}){return this.lucasDivide(e,t,n)}mwnGoldenDivide(e,t,n={}){let r=this._generateNodeId(`mwnGoldenDivide`),i=this._resolveId(e),a=n.autoGMT?this._resolveId(this.goldenMatrixTransform(t,n)):this._resolveId(t),o=n.maxBins||this.options.limbCount*32||1024,s=!!(e&&(e.isGMT||e.isPBA)||n.isGMTA),c=!!(t&&(t.isGMT||t.isPBA||t.isLucas)||n.isGMTB||n.autoGMT),l=n.ordinal_mode;l===void 0&&(l=!s&&!c?0:!s&&c?2:s&&c?3:4);let u=n.return_remainder||+!!n.withRemainder;return this.nodes.push({id:r,process:`mwn_golden_divide`,inputs:[i,a],outputs:`${r}_out`,params:{maxBins:o,ordinal_mode:l,return_remainder:u,...n}}),new z(`${r}_out`)}goldenDivMWN(e,t,n={}){return this.mwnGoldenDivide(e,t,n)}goldenDiv(e,t,n={}){return this.mwnGoldenDivide(e,t,n)}gDiv(e,t,n={}){return this.mwnGoldenDivide(e,t,n)}gdiv(e,t,n={}){return this.mwnGoldenDivide(e,t,n)}_fibScalarU32(e){let t=Number(e);if(t<=0)return 0;if(t===1||t===2)return 1;let n=1,r=1;for(let e=3;e<=t;e++){let e=n+r;n=r,r=e}return r}mwnAdic(e,t,n=8,r={}){let i=this._generateNodeId(`mwnAdic`),a=this._resolveId(e),o=!!(e&&e.isGoldenSpectrum||r.isGoldenSpectrum),s=!!(e&&(e.isGMT||e.isPBA)&&!o||r.isGMT),c=r.ordinal_mode===void 0?o?3:s?2:0:Number(r.ordinal_mode),l=r.k_base===void 0?0:Number(r.k_base),u=this.options.limbCount||8,d=Math.max(1,Math.min(Number(n),u)),f=r.maxBins||e&&e.maxBins||u*32||1024;return this.nodes.push({id:i,process:`mwn_adic`,inputs:[a],outputs:`${i}_out`,params:{base_val:Number(t),num_digits:d,ordinal_mode:c,k_base:l,maxBins:f,...r}}),new z(`${i}_out`)}gAdic(e,t=5,n=8,r={}){let i=r.base_val===void 0?this._fibScalarU32(t):Number(r.base_val);return this.mwnAdic(e,i,n,{...r,k_base:Number(t)})}pAdic(e,t=5,n=8,r={}){let i=r.k_base===void 0?0:Number(r.k_base);return this.mwnAdic(e,Number(t),n,{...r,k_base:i})}mwnPisanoMod(e,t=5,n={}){let r=this._generateNodeId(`mwnPisanoMod`),i=this._resolveId(e),a=!!(e&&e.isGoldenSpectrum||n.isGoldenSpectrum),o=!!(e&&(e.isGMT||e.isPBA)&&!a||n.isGMT),s=n.ordinal_mode===void 0?a?3:o?2:0:Number(n.ordinal_mode),c=this.options.limbCount||8,l=Math.max(c*32||1024,Number(t)+2),u=n.maxBins||(e&&e.maxBins?Math.max(e.maxBins,l):l);this.nodes.push({id:r,process:`mwn_pisano_mod`,inputs:[i],outputs:`${r}_out`,params:{m_base:Number(t),ordinal_mode:s,maxBins:u,...n}});let d=new z(`${r}_out`);return d.isGoldenSpectrum=!0,d.maxBins=u,d}pisanoMod(e,t=5,n={}){return this.mwnPisanoMod(e,t,n)}gMod(e,t=5,n={}){return this.mwnPisanoMod(e,t,n)}gmod(e,t=5,n={}){return this.mwnPisanoMod(e,t,n)}_ensureGoldenGraphConstants(){if(!this.options.goldenContext){let e=new nn({precision:this.options.fpBits||128});e.setGoldenContext(),this.options.goldenContext={phi:e.PHI_FIXED,log2Phi:e.LOG2_PHI_FIXED,invLog2Phi:e.INV_LOG2_PHI_FIXED,c:e.C_QBITS_OFFSET_FIXED,delta:e.DELTA_FIXED}}}goldenMatrixTransform(e,t={},n={}){let r=null,i={};t instanceof z||typeof t==`string`?(r=t,i=n):i=t;let a=this._generateNodeId(`goldenMatrixTransform`),o=this._resolveId(e),s=i.maxBins||this.options.limbCount*32||1024,c=this.options.fpBits||128,l=Math.floor(c/32),u;if(r)u=this._resolveId(r);else{this._ensureGoldenGraphConstants();let e=this.options.goldenContext,t=1n<<BigInt(c),n=this._resolveId(this.tensor(t)),r=this.mul(o,n),i=this._resolveId(this.tensor(e.c)),a=this._resolveId(this.tensor(0n)),s=this.fpLog2(r,a),l=e.invLog2Phi?this.fpMultiply(s,this._resolveId(this.tensor(e.invLog2Phi))):this.fpDivide(s,this._resolveId(this.tensor(e.log2Phi)));u=this.sub(l,i)}let d=i.delta_scaled;if(d===void 0){this._ensureGoldenGraphConstants();let e=this.options.goldenContext,t=typeof e.delta==`bigint`?e.delta:rn(c);d=Number(t>>BigInt(Math.max(0,c-32))&4294967295n)}else if(typeof d==`bigint`)d=Number(d>>BigInt(Math.max(0,c-32))&4294967295n);else if(d&&d.ref){this._ensureGoldenGraphConstants();let e=this.options.goldenContext,t=typeof e.delta==`bigint`?e.delta:rn(c);d=Number(t>>BigInt(Math.max(0,c-32))&4294967295n)}return this.nodes.push({id:a,process:`golden_matrix_transform`,inputs:[o,u],outputs:`${a}_out`,params:{...i,maxBins:s,delta_scaled:d,fp_limbs:l}}),new z(`${a}_out`)}gmt(e,t={},n={}){return this.goldenMatrixTransform(e,t,n)}lucasMatrixTransform(e,t={},n={}){let r=null,i={};t instanceof z||typeof t==`string`?(r=t,i=n):i=t;let a=this._generateNodeId(`lucasMatrixTransform`),o=this._resolveId(e),s=i.maxBins||this.options.limbCount*32||1024,c=this.options.fpBits||128,l=Math.floor(c/32),u;if(r)u=this._resolveId(r);else{this._ensureGoldenGraphConstants();let e=this.options.goldenContext,t=1n<<BigInt(c),n=this._resolveId(this.tensor(t)),r=this.mul(o,n),i=this._resolveId(this.tensor(e.c)),a=this._resolveId(this.tensor(0n)),s=this.fpLog2(r,a),l=e.invLog2Phi?this.fpMultiply(s,this._resolveId(this.tensor(e.invLog2Phi))):this.fpDivide(s,this._resolveId(this.tensor(e.log2Phi)));u=this.sub(l,i)}let d=i.delta_scaled;if(d===void 0){this._ensureGoldenGraphConstants();let e=this.options.goldenContext,t=typeof e.delta==`bigint`?e.delta:rn(c);d=Number(t>>BigInt(Math.max(0,c-32))&4294967295n)}else if(typeof d==`bigint`)d=Number(d>>BigInt(Math.max(0,c-32))&4294967295n);else if(d&&d.ref){this._ensureGoldenGraphConstants();let e=this.options.goldenContext,t=typeof e.delta==`bigint`?e.delta:rn(c);d=Number(t>>BigInt(Math.max(0,c-32))&4294967295n)}return this.nodes.push({id:a,process:`lucas_matrix_transform`,inputs:[o,u],outputs:`${a}_out`,params:{...i,maxBins:s,delta_scaled:d,fp_limbs:l}}),new z(`${a}_out`)}lmt(e,t={},n={}){return this.lucasMatrixTransform(e,t,n)}fmt(e,t={},n={}){return this.lucasMatrixTransform(e,t,n)}bandedLucasMultiply(e,t,n={}){let r=this._generateNodeId(`bandedLucasMultiply`),i=this._resolveId(e),a;a=n.isLucasB?this._resolveId(t):this._resolveId(this.lucasMatrixTransform(t,n));let o=n.maxBins||this.options.limbCount*32||1024,s=n.words_per_band||1;return this.nodes.push({id:r,process:`banded_lucas_multiply`,inputs:[i,a],outputs:`${r}_out`,params:{maxBins:o,words_per_band:s,...n}}),new z(`${r}_out`)}bandedMul(e,t,n={}){return this.bandedLucasMultiply(e,t,n)}mwnGoldenMultiply(e,t,n={}){let r=this._generateNodeId(`mwnGoldenMultiply`),i=this._resolveId(e),a=n.autoLMT?this._resolveId(this.lucasMatrixTransform(t,n)):this._resolveId(t),o=n.maxBins||this.options.limbCount*32||1024,s=n.words_per_band||1,c=n.ordinal_mode||0;return this.nodes.push({id:r,process:`mwn_golden_multiply`,inputs:[i,a],outputs:`${r}_out`,params:{maxBins:o,words_per_band:s,ordinal_mode:c,...n}}),new z(`${r}_out`)}goldenMulMWN(e,t,n={}){return this.mwnGoldenMultiply(e,t,n)}goldenMaterialize(e,t={}){let n=this._generateNodeId(`goldenMaterialize`),r=this._resolveId(e),i=t.maxBins||this.options.limbCount*32||1024,a=!!(e&&(e.isGMT||e.isPBA)&&!e.isGoldenSpectrum||t.isBitpacked),o=t.input_mode===void 0?+!!a:Number(t.input_mode);return this.nodes.push({id:n,process:`golden_materialize`,inputs:[r],outputs:`${n}_out`,params:{maxBins:i,input_mode:o,...t}}),new z(`${n}_out`)}gMaterialize(e,t={}){return this.goldenMaterialize(e,t)}materialize(e,t={}){return this.goldenMaterialize(e,t)}toMWN(e,t={}){return this.goldenMaterialize(e,t)}fpRound(e){let t=this._generateNodeId(`fpRound`),n=this._resolveId(e);return this.nodes.push({id:t,process:`MWNFPRoundProcess`,inputs:[n],outputs:`${t}_out`}),new z(`${t}_out`)}fpFloor(e){let t=this._generateNodeId(`fpFloor`),n=this._resolveId(e);return this.nodes.push({id:t,process:`MWNFPFloorProcess`,inputs:[n],outputs:`${t}_out`}),new z(`${t}_out`)}fpCeil(e){let t=this._generateNodeId(`fpCeil`),n=this._resolveId(e);return this.nodes.push({id:t,process:`MWNFPCeilProcess`,inputs:[n],outputs:`${t}_out`}),new z(`${t}_out`)}fpLog2(e,t){let n=this._generateNodeId(`fpLog2`),r=this._resolveId(e),i=this._resolveId(t);return this.nodes.push({id:n,process:`MWNFPLog2Process`,inputs:[r,i],outputs:`${n}_out`}),new z(`${n}_out`)}exp(e,t,n=this.limbs_per_mwn){return this.addNode(`MWNExpProcess`,[e,t],{limbs_per_mwn:n})}square(e,t=1){return this.addNode(`MWNSquareIdentitySProcess`,[e],{size:t})}pow(e,t,n=this.limbs_per_mwn){return t===2||t===2n?this.square(e,n):this.exp(e,BigInt(t),n)}matMul(e,t,n,r,i){let a=this._generateNodeId(`matMul`),o=this._resolveId(e),s=this._resolveId(t);return this.nodes.push({id:a,process:`MWNMatMulProcess`,inputs:[o,s],outputs:`${a}_out`,params:{rowsA:n,colsA_rowsB:r,colsB:i}}),new z(`${a}_out`)}transpose(e,t,n){let r=this._generateNodeId(`transpose`),i=this._resolveId(e);return this.nodes.push({id:r,process:`MWNTransposeProcess`,inputs:[i],outputs:`${r}_out`,params:{rows:t,cols:n}}),new z(`${r}_out`)}matrixAddScalar(e,t,n){let r=this._generateNodeId(`matrixAddScalar`),i=this._resolveId(e),a=this._resolveId(t);return this.nodes.push({id:r,process:`MWNMatrixAddScalarProcess`,inputs:[i,a],outputs:`${r}_out`,params:{matrix_size:n,size:n}}),new z(`${r}_out`)}fpMultiply(e,t,n=1){let r=this._generateNodeId(`fpMultiply`),i=this._resolveId(e),a=this._resolveId(t);return this.nodes.push({id:r,process:`MWNFPMultiplyProcess`,inputs:[i,a],outputs:`${r}_out`,params:{size:n}}),new z(`${r}_out`)}fpSquare(e,t=1){let n=this._generateNodeId(`fpSquare`),r=this._resolveId(e);return this.nodes.push({id:n,process:`MWNFPSquareIdentitySProcess`,inputs:[r],outputs:`${n}_out`,params:{size:t}}),new z(`${n}_out`)}fpDivide(e,t,n=1,r=1){let i=this._generateNodeId(`fpDivide`),a=this._resolveId(e),o=this._resolveId(t);return this.nodes.push({id:i,process:`MWNFPDivideProcess`,inputs:[a,o],outputs:`${i}_out`,params:{size:n,size_B:r}}),new z(`${i}_out`)}fpExp2(e,t){let n=this._generateNodeId(`fpExp2`),r=this._resolveId(e),i=this._resolveId(t);return this.nodes.push({id:n,process:`MWNFPExp2Process`,inputs:[r,i],outputs:`${n}_out`}),new z(`${n}_out`)}sub(e,t,n=1){return this.subtract(e,t,n)}min(e,t,n=1){let r=this._generateNodeId(`min`),i=this._resolveId(e),a=this._resolveId(t);return this.nodes.push({id:r,process:`MWNMinProcess`,inputs:[i,a],outputs:`${r}_out`,params:{size:n}}),new z(`${r}_out`)}max(e,t,n=1){let r=this._generateNodeId(`max`),i=this._resolveId(e),a=this._resolveId(t);return this.nodes.push({id:r,process:`MWNMaxProcess`,inputs:[i,a],outputs:`${r}_out`,params:{size:n}}),new z(`${r}_out`)}msb(e,t=1){let n=this._generateNodeId(`msb`),r=this._resolveId(e);return this.nodes.push({id:n,process:`MWNMsbProcess`,inputs:[r],outputs:`${n}_out`,params:{size:t}}),new z(`${n}_out`)}lsb(e,t=1){let n=this._generateNodeId(`lsb`),r=this._resolveId(e);return this.nodes.push({id:n,process:`MWNLsbProcess`,inputs:[r],outputs:`${n}_out`,params:{size:t}}),new z(`${n}_out`)}gModMultiply(e,t,n){let r=this._generateNodeId(`modMultiply`),i=this._resolveId(e),a=this._resolveId(t),o=this._resolveId(n);return this.nodes.push({id:r,process:`MWNModMultiplyProcess`,inputs:[i,a,o],outputs:`${r}_out`}),new z(`${r}_out`)}modMultiply(e,t,n){let r=this._generateNodeId(`modMultiply`),i=this._resolveId(e),a=this._resolveId(t),o=this._resolveId(n);return this.nodes.push({id:r,process:`MWNModMultiplyProcess`,inputs:[i,a,o],outputs:`${r}_out`}),new z(`${r}_out`)}modExp(e,t,n){let r=this._generateNodeId(`modExp`),i=this._resolveId(e),a=this._resolveId(t),o=this._resolveId(n);return this.nodes.push({id:r,process:`MWNModExpProcess`,inputs:[i,a,o],outputs:`${r}_out`}),new z(`${r}_out`)}fpDynamicExpScale(e,t,n,r){let i=this._generateNodeId(`fpDynamicExpScale`),a=this._resolveId(e),o=this._resolveId(t),s=this._resolveId(n),c=this._resolveId(r);return this.nodes.push({id:i,process:`MWNFPDynamicExpScaleProcess`,inputs:[a,o,s,c],outputs:`${i}_out`}),new z(`${i}_out`)}pbaMatMul(e,t,n,r,i){let a=this._generateNodeId(`pbaMatMul`),o=this._resolveId(e),s=this._resolveId(t);return this.nodes.push({id:a,process:`PbaMatMulProcess`,inputs:[o,s],outputs:`${a}_out`,params:{rows:n,cols:r,inner:i}}),new z(`${a}_out`)}pbaReLU(e,t=1){let n=this._generateNodeId(`pbaReLU`),r=this._resolveId(e);return this.nodes.push({id:n,process:`PbaReLUProcess`,inputs:[r],outputs:`${n}_out`,params:{numElements:t}}),new z(`${n}_out`)}pbaAlgebraicSoftmax(e,t=1){let n=this._generateNodeId(`pbaAlgebraicSoftmax`),r=this._resolveId(e);return this.nodes.push({id:n,process:`PbaAlgebraicSoftmaxProcess`,inputs:[r],outputs:`${n}_out`,params:{seqLength:t}}),new z(`${n}_out`)}pbaZeckendorfDiv(e,t,n=1){let r=this._generateNodeId(`pbaZeckendorfDiv`),i=this._resolveId(e),a=this._resolveId(t);return this.nodes.push({id:r,process:`PbaZeckendorfDivProcess`,inputs:[i,a],outputs:`${r}_out`,params:{numElements:n}}),new z(`${r}_out`)}fpTaylorExp(e,t=15){let n=1n<<128n,r=e;n=this.add(n,r);for(let i=2;i<=t;i++){r=this.fpMultiply(r,e);let t=BigInt(i)<<128n;r=this.fpDivide(r,t),n=this.add(n,r)}return n}fpTaylorExp2(e,t=15){let n=this.fpMultiply(e,235865763225513294137944142764154484399n);return this.fpTaylorExp(n,t)}tensor(e){return new z(this._resolveId(e))}input(e){return new z(e)}},on=class{static async compute(e,t,n={},r=1,i=null){let a=performance.now(),o=t.options||{limbCount:8,fpBits:128},s=await ue(e,o);s.engineCache||={};let c=(typeof r==`number`?`batch_${r}`:`single`)+`_${o.limbCount}_${o.fpBits}_${o.maxBins||``}`,l=s.engineCache[c];l||(l=new ee(s,o),s.engineCache[c]=l);let u=performance.now();!s.has_logged_p2&&(typeof window<`u`||{}.NUMERAK_VERBOSE)&&(console.log(`[Timer] Engine Init: ${(u-a).toFixed(2)} ms`),s.has_logged_p2=!0);let d={...n};if(t.constants){for(let[e,n]of Object.entries(t.constants))if(!d[e]){let t=l.compiler.options.limbCount;if(Array.isArray(n)){let i=new Uint32Array(t*n.length*r);for(let e=0;e<r;e++)for(let r=0;r<n.length;r++){let a=n[r];for(let o=0;o<t;o++)i[e*n.length*t+r*t+o]=Number(a>>BigInt(o*32)&4294967295n)}d[e]=i}else{let i=new Uint32Array(t*r);for(let e=0;e<r;e++)for(let r=0;r<t;r++)i[e*t+r]=Number(n>>BigInt(r*32)&4294967295n);d[e]=i}}}let f=i&&typeof i==`object`&&i.id?i.id:i;if(t.nodes.length===0){let e;e=f&&d[f]?d[f]:Object.values(d)[0]||new Uint32Array(o.limbCount*r);let t=[],n=f||`results`;for(let i=0;i<r;i++){let r=e.slice(i*o.limbCount,(i+1)*o.limbCount);t.push({[n]:r,results:r})}return Promise.resolve(t)}let p=f;return p||=t.nodes[t.nodes.length-1].outputs,new Promise((e,n)=>{let i=l.exec(t.nodes,d,p,r);l.on(i,(t,r)=>{if(t)n(t);else if(r&&r.heap){let{heap:t,map:n,finalOutputId:i}=r,a=n.get(i).heap_index,o=l.compiler.options.limbCount,s=t.slice(a*o,(a+1)*o);s.fullHeap=t,s.heapMap=n,s.instructions=r.instructions,e(s)}else e(r)})})}};typeof window<`u`&&(window.NumerakGraph=an,window.Numerak=on);var sn={ALGEBRAIC:`ALGEBRAIC`,GEOMETRIC:`GEOMETRIC`,DEFERRED:`DEFERRED`},B=class e{constructor(e,t=sn.ALGEBRAIC){this.data=e,this.state=t}static fromMatrix(t){return new e(new P([fe.parseMatrix(t)]),sn.ALGEBRAIC)}static fromDorf(t){return new e(t,sn.ALGEBRAIC)}add(t){return new e({op:`ADD`,left:this,right:t},sn.DEFERRED)}sub(t){return new e({op:`SUB`,left:this,right:t},sn.DEFERRED)}mul(t){return new e({op:`MUL`,left:this,right:t},sn.DEFERRED)}lucasMultiply(t,n=7){return new e({op:`LUCAS_MUL`,left:this,right:t,base:n},sn.DEFERRED)}lucasMul(e,t=7){return this.lucasMultiply(e,t)}goldenMul(e,t=7){return this.lucasMultiply(e,t)}gMul(e,t=7){return this.lucasMultiply(e,t)}lucasDivide(t){return new e({op:`LUCAS_DIV`,left:this,right:t},sn.DEFERRED)}lucasDiv(e){return this.lucasDivide(e)}goldenDiv(e){return this.lucasDivide(e)}gDiv(e){return this.lucasDivide(e)}div(t){return new e({op:`DIV`,left:this,right:t},sn.DEFERRED)}zmod(t){return new e({op:`ZMOD`,left:this,right:t},sn.DEFERRED)}toAlgebraic(){if(this.state===sn.ALGEBRAIC)return this.data;if(this.state===sn.GEOMETRIC)throw Error(`Cannot algebraically compress an un-factorable geometric waveform.`);let e=this.data.left.toAlgebraic(),t=this.data.right.toAlgebraic();switch(this.data.op){case`ADD`:return e.add(t);case`SUB`:return e.sub(t);case`MUL`:return e.mul(t);case`LUCAS_MUL`:return e.lucasMultiply(t,this.data.base||7);case`LUCAS_DIV`:return e.lucasDivide(t).quotient;case`DIV`:return e.div(t).quotient;case`ZMOD`:return e.zmod(t);default:throw Error(`Unknown operator ${this.data.op}`)}}toGeometric(){if(this.state===sn.GEOMETRIC)return this.data;if(this.state===sn.ALGEBRAIC)return this.data.toSteps();let e=this.data.left.toGeometric(),t=this.data.right.toGeometric();return this.data.op===`ADD`?P.mergeSteps(e,t):this.toAlgebraic().toSteps()}async computeGmod(e,t){let n=this.toAlgebraic(),r=t.toAlgebraic(),i=BigInt(Math.max(...r.getRoots())),a=0n,o=await e.fib(e.int(i)).compute().then(t=>e._extractBigInt(t,!0));if(o<=1n)return 0n;for(let t of n.getRoots()){let n=await e.gmod(BigInt(t),i);a=(a+BigInt(n))%o}return a}};function cn(e){return Array.isArray(e)&&Array.isArray(e[0])}function ln(e){if(!Array.isArray(e))return{shape:[1],flatData:[e]};if(!cn(e))return{shape:[e.length],flatData:e};let t=[],n=e;for(;Array.isArray(n);)t.push(n.length),n=n[0];return{shape:t,flatData:e.flat(1/0)}}var un=class{constructor(e=null,t={limbCount:8,fpBits:128},n=null){this.runtime=e,this.builder=new an(t),this.computeOverride=n,this.goldenLog2Phi=null,this.goldenC=null,this.goldenPhi=null,this._goldenDiscriminant=null,this.goldenDelta=null,this.setGoldenContext(t.fpBits||128)}setConstants(e,t=null){typeof e==`number`?this.setGoldenContext(e):e&&t&&(this.goldenLog2Phi=e instanceof V?e:this.fp(e),this.goldenInvLog2Phi=null,this.goldenC=t instanceof V?t:this.fp(t))}setDefaultGoldenContext(e=null,t=null,n=null){return this.setGoldenContext(e,t,n)}setGoldenContext(e=128,t=null,n=null){let r=this.builder.options.fpBits||128,i=null;typeof e==`number`?(r=e,this.builder.options.fpBits=r):typeof e==`bigint`&&(i=e);let a=new nn({precision:r});return a.setGoldenContext(i,t,n),this.goldenLog2Phi=this.fp(a.LOG2_PHI_FIXED,{raw:!0}),this.goldenInvLog2Phi=this.fp(a.INV_LOG2_PHI_FIXED,{raw:!0}),this.goldenC=this.fp(a.C_QBITS_OFFSET_FIXED,{raw:!0}),this.goldenPhi=this.fp(a.PHI_FIXED,{raw:!0}),this._goldenDiscriminant=this.fp(a.DELTA_FIXED,{raw:!0}),this.goldenDelta=this._goldenDiscriminant,this.builder.options.goldenContext={phi:a.PHI_FIXED,log2Phi:a.LOG2_PHI_FIXED,invLog2Phi:a.INV_LOG2_PHI_FIXED,c:a.C_QBITS_OFFSET_FIXED,delta:a.DELTA_FIXED},this}_deriveGoldenConstants(e){return this.setGoldenContext(e)}get goldenDiscriminant(){return this._ensureGoldenConstants(),this._goldenDiscriminant}get discriminant(){return this._ensureGoldenConstants(),this._goldenDiscriminant}get delta(){return this._ensureGoldenConstants(),this._goldenDiscriminant}get phi(){return this._ensureGoldenConstants(),this.goldenPhi}get C(){return this._ensureGoldenConstants(),this.goldenC}get zero(){return this.int(0n)}gLog(e){return(e instanceof V?e:this.int(e)).gLog()}gExp(e){return(e instanceof V?e:this.fp(e)).gExp()}lg(e){return(e instanceof V?e:this.int(e)).lg()}gxp(e){return(e instanceof V?e:this.fp(e)).gxp()}parseCalculus(e){return fe.parseMatrix(e)}_ensureGoldenConstants(){(!this.goldenLog2Phi||!this.goldenC||!this._goldenDiscriminant)&&this.setGoldenContext(this.builder.options.fpBits||128)}fp(e,t={}){let n=t.shape||null,r=t.raw===!0,i=this.builder.options.fpBits;if(e instanceof z)return new fn(this,e,n||[1]);if(typeof e==`string`)return new fn(this,this.builder.input(e),n||[1]);let a=e=>{let n=e;if(r)return n;if(typeof n==`bigint`)n<<=BigInt(i);else if(typeof n==`number`){let e=BigInt(Math.floor(n)),t=n-Math.floor(n),r=``;for(let e=0;e<i;e++)t*=2,t>=1?(r+=`1`,--t):r+=`0`;n=e<<BigInt(i)|(r?BigInt(`0b`+r):0n)}if(t.intBits!==void 0&&t.fracBits!==void 0){let e=(1n<<BigInt(t.intBits+t.fracBits))-1n,r=BigInt(i-t.fracBits);n=(n>>r&e)<<r}return n},o=ln(e),s=o.flatData.map(a),c;return c=e instanceof z?e:this.builder.tensor(s),new fn(this,c,n||o.shape)}int(e,t={}){let n=t.shape||null,r=t.bits||null,i=t.pad||0;if(e instanceof z)return new dn(this,e,n||[1]);if(typeof e==`string`)return new dn(this,this.builder.input(e),n||[1]);let a=ln(e),o=a.flatData.map(e=>{let t=typeof e==`bigint`?e:BigInt(e);if(r!==null){let e=(1n<<BigInt(r))-1n;t&=e}return i>0&&(t<<=BigInt(i)),t}),s=this.builder.tensor(o);return new dn(this,s,n||a.shape)}intRandom(e={}){let t,n=0,r=null,i=null;typeof e==`number`?t=e:(t=e.bits||this.builder.options.limbCount*32,n=e.pad||0,r=e.min,i=e.max);let a=0n;for(let e=0n;e<BigInt(t);e++){let t,n;do t=Math.random()>=.5?1n:0n,n=Math.random()>=.5?1n:0n;while(t===n);t===1n&&(a|=1n<<e)}a<<=BigInt(n);let o=this.int(a);return r&&(o=o.max(r)),i&&(o=o.min(i)),o}fpRandom(e=1,t=null,n=null,r=null){t===null&&(t=this.builder.options.fpBits-e);let i=this.builder.options.fpBits-t,a=e+t,o=0n;for(let e=0n;e<BigInt(a);e++){let t,n;do t=Math.random()>=.5?1n:0n,n=Math.random()>=.5?1n:0n;while(t===n);t===1n&&(o|=1n<<e)}o<<=BigInt(i);let s=this.fp(o,{raw:!0});return n&&(s=s.max(n)),r&&(s=s.min(r)),s}async compute(e,t={},n=1){if(this.computeOverride)return await this.computeOverride(e,t,n);let r=e&&typeof e==`object`&&e.id?e.id:e,i=r?this.builder.optimize([r],{treeShake:!0}):this.builder;return await on.compute(this.runtime,i,t,n,r)}_extractBigInt(e,t,n=!1){if(n)return this.decodePBA(e);let r=0n,i=BigInt(this.builder.options.limbCount*32);if(typeof e==`bigint`)r=e;else{let t=e;if(e&&e.data?t=e.data:Array.isArray(e)&&e.length>0&&typeof e[0]==`object`&&(t=e[0].results||e[0][Object.keys(e[0])[0]]||e[0]),typeof t==`bigint`)return t;let n=Math.min(t.length,this.builder.options.limbCount);for(let e=0;e<n;e++)r|=BigInt(t[e])<<BigInt(e*32)}return(r&1n<<i-1n)!=0n&&(r-=1n<<i),t&&(r>>=BigInt(this.builder.options.fpBits)),r}decodeGoldenSpectrum(e){if(typeof e==`bigint`)return e;let t=e;if(e&&e.data?t=e.data:Array.isArray(e)&&e.length>0&&typeof e[0]==`object`&&(t=e[0].results||e[0][Object.keys(e[0])[0]]||e[0]),typeof t==`bigint`)return t;let n=t.length,r=0;for(let e=n-1;e>=1;e--)if(t[e]|0){r=e;break}if(r===0)return 0n;let i=0n,a=0n;for(let e=r;e>=1;e--){let n=BigInt(t[e]|0),r=i+a+n;a=i,i=r}return i}toString(e,t=10,n=0,r=!1){let i=e;if(e instanceof V)throw Error(`toString requires raw buffer from compute(), not a Tensor. Call compute() first.`);let a=r||e&&e.isPBA===!0,o=this._extractBigInt(i,!1,a),s=o<0n;if(s&&(o=-o),n===0)return(s?`-`:``)+o.toString(t);let c=1n<<BigInt(n),l=o/c,u=o%c;if(u===0n)return(s?`-`:``)+l.toString(t);let d=``,f=BigInt(t);for(let e=0;e<20;e++){u*=f;let e=u/c;if(d+=e.toString(t),u%=c,u===0n)break}return`${s?`-`:``}${l.toString(t)}.${d}`}_cpuFib(e){let t=typeof e==`bigint`?e:BigInt(e);if(t<=0n)return 0n;if(t===1n||t===2n)return 1n;this._fibCache||=new Map([[0n,0n],[1n,1n],[2n,1n],[3n,2n],[4n,3n],[5n,5n]]);let n=this._fibCache.get(t);if(n!==void 0)return n;let r=0n,i=t;for(;i>1n;)i>>=1n,r+=1n;let a=0n,o=1n;for(let e=r;e>=0n;e--){let n=a*((o<<1n)-a),r=a*a+o*o;(t>>e&1n)==0n?(a=n,o=r):(a=r,o=n+r)}return this._fibCache.size<4096&&this._fibCache.set(t,a),a}encodePBA(e,t=1024){let n=Math.ceil(t/32),r=new Uint32Array(n),i=[];if(Array.isArray(e))i=e;else if(e instanceof P)i=e.getRoots();else if(e&&typeof e.toAlgebraic==`function`)i=e.toAlgebraic().getRoots();else if(e instanceof V){if(e.isPBA&&e.defaultInputs){let t=Object.values(e.defaultInputs)[0];if(t instanceof Uint32Array)return t}let t=this.builder.constants[e.ref.id];if(t!==void 0){let e=Array.isArray(t)?t[0]:t;i=P.factorIntegerToZeckendorf(BigInt(e))}}else(typeof e==`bigint`||typeof e==`number`)&&(i=P.factorIntegerToZeckendorf(BigInt(e)));for(let e of i){let n=Number(e);if(n>=0&&n<t){let e=Math.floor(n/32),t=n%32;r[e]|=1<<t}}return r}decodePBA(e,t=1024){if(typeof e==`bigint`)return e;let n=e;if(e&&e.data?n=e.data:Array.isArray(e)&&e.length>0&&typeof e[0]==`object`&&(n=e[0].results||e[0][Object.keys(e[0])[0]]||e[0]),!n||!Array.isArray(n)&&!(n instanceof Uint32Array))return 0n;let r=[],i=Math.min(n.length,Math.ceil(t/32));for(let e=0;e<i;e++){let t=n[e];if(t!==0)for(let n=0;n<32;n++)t&1<<n&&r.push(e*32+n)}return P.decodeZeckendorf(r)}pbaGoldenMul(e,t,n={}){if(e instanceof B||t instanceof B){let r=e instanceof B?e:B.fromDorf(P.fromBigInt(e)),i=t instanceof B?t:B.fromDorf(P.fromBigInt(t));return r.goldenMul(i,n.base||7)}if(e instanceof P||t instanceof P){let r=e instanceof P?e:P.fromBigInt(e),i=t instanceof P?t:P.fromBigInt(t);return r.goldenMul(i,n.base||7)}let r=n.maxBins||this.builder.options.limbCount*32||1024;if(e instanceof V&&e.isPBA&&t instanceof V&&t.isPBA){let i=this.builder.lucasMultiply(e.ref,t.ref,{maxBins:r,...n}),a=new dn(this,i,[1]);return a.isPBA=!0,a.maxBins=r,a.defaultInputs={...e.defaultInputs||{},...t.defaultInputs||{}},a}let i=this.encodePBA(e,r),a=this.encodePBA(t,r),o=this.builder.input(this.builder._generateNodeId(`pba_a`)),s=this.builder.input(this.builder._generateNodeId(`pba_b`)),c=this.builder.lucasMultiply(o,s,{maxBins:r,...n}),l=new dn(this,c,[1]);return l.isPBA=!0,l.maxBins=r,l.defaultInputs={[o.id]:i,[s.id]:a},l}legacyGMul(e,t,n={}){return this.pbaGoldenMul(e,t,n)}lucasMul(e,t,n={}){return this.pbaGoldenMul(e,t,n)}lucasMultiply(e,t,n={}){return this.pbaGoldenMul(e,t,n)}goldenMul(e,t,n={}){return this.mwnGoldenMultiply(e,t,n)}gMul(e,t,n={}){return this.mwnGoldenMultiply(e,t,n)}gmul(e,t,n={}){return this.mwnGoldenMultiply(e,t,n)}pbaGoldenDiv(e,t,n={}){if(e instanceof B||t instanceof B){let n=e instanceof B?e:B.fromDorf(P.fromBigInt(e)),r=t instanceof B?t:B.fromDorf(P.fromBigInt(t));return n.goldenDiv(r)}if(e instanceof P||t instanceof P){let r=e instanceof P?e:P.fromBigInt(e),i=t instanceof P?t:P.fromBigInt(t),a=r.goldenDiv(i);return n.withRemainder?a:a.quotient}let r=n.maxBins||this.builder.options.limbCount*32||1024;if(e instanceof V&&e.isPBA&&t instanceof V&&t.isPBA){let i=this.builder.lucasDivide(e.ref,t.ref,{maxBins:r,...n}),a=new dn(this,i,[1]);return a.isPBA=!0,a.maxBins=r,a.defaultInputs={...e.defaultInputs||{},...t.defaultInputs||{}},a}let i=this.encodePBA(e,r),a=this.encodePBA(t,r),o=this.builder.input(this.builder._generateNodeId(`pba_a`)),s=this.builder.input(this.builder._generateNodeId(`pba_b`)),c=this.builder.lucasDivide(o,s,{maxBins:r,...n}),l=new dn(this,c,[1]);return l.isPBA=!0,l.maxBins=r,l.defaultInputs={[o.id]:i,[s.id]:a},l}legacyGDiv(e,t,n={}){return this.pbaGoldenDiv(e,t,n)}lucasDiv(e,t,n={}){return this.pbaGoldenDiv(e,t,n)}lucasDivide(e,t,n={}){return this.pbaGoldenDiv(e,t,n)}goldenDiv(e,t,n={}){return this.mwnGoldenDivide(e,t,n)}gDiv(e,t,n={}){return this.mwnGoldenDivide(e,t,n)}gdiv(e,t,n={}){return this.mwnGoldenDivide(e,t,n)}div(e,t){let n=e instanceof V?e:this.int(e),r=t instanceof V?t:this.int(t);return n.div(r)}goldenMatrixTransform(e,t={}){this._ensureGoldenConstants();let n=e instanceof V?e:this.int(e),r=(n.type===`FP`?n:n.fp()).lg(),i=t.maxBins||this.builder.options.limbCount*32||1024,a=t.delta_scaled===void 0?this.goldenDiscriminant:t.delta_scaled,o=this.builder.goldenMatrixTransform(n.ref,r.ref,{maxBins:i,delta_scaled:a,...t}),s=new dn(this,o,n.shape);return s.isGMT=!0,s.maxBins=i,s}gmt(e,t={}){return this.goldenMatrixTransform(e,t)}lucasMatrixTransform(e,t={}){this._ensureGoldenConstants();let n=e instanceof V?e:this.int(e),r=(n.type===`FP`?n:n.fp()).lg(),i=t.maxBins||this.builder.options.limbCount*32||1024,a=t.delta_scaled===void 0?this.goldenDiscriminant:t.delta_scaled,o=this.builder.lucasMatrixTransform(n.ref,r.ref,{maxBins:i,delta_scaled:a,...t}),s=new dn(this,o,n.shape);return s.isLucas=!0,s.maxBins=i,s}lmt(e,t={}){return this.lucasMatrixTransform(e,t)}fmt(e,t={}){return this.lucasMatrixTransform(e,t)}bandedLucasMultiply(e,t,n={}){let r=n.maxBins||this.builder.options.limbCount*32||1024,i=n.words_per_band||1,a=e instanceof V?e:this.int(e),o=t instanceof V?t:this.int(t),s=a;a.isPBA||(s=this.goldenMatrixTransform(a,{maxBins:r,...n}));let c=o;o.isLucas||(c=this.lucasMatrixTransform(o,{maxBins:r,...n}));let l=this.builder.bandedLucasMultiply(s.ref,c.ref,{maxBins:r,words_per_band:i,isLucasB:!0,...n}),u=new dn(this,l,[1]);return u.isPBA=!1,u.isGoldenSpectrum=!0,u.maxBins=r,u.defaultInputs={...s.defaultInputs||{},...c.defaultInputs||{}},u}bandedMul(e,t,n={}){return this.bandedLucasMultiply(e,t,n)}mwnGoldenMultiply(e,t,n={}){if(e instanceof B||t instanceof B){let r=e instanceof B?e:B.fromDorf(P.fromBigInt(e)),i=t instanceof B?t:B.fromDorf(P.fromBigInt(t));return r.goldenMul(i,n.base||7)}if(e instanceof P||t instanceof P){let r=e instanceof P?e:P.fromBigInt(e),i=t instanceof P?t:P.fromBigInt(t);return r.goldenMul(i,n.base||7)}let r=n.maxBins||this.builder.options.limbCount*32||1024,i=n.words_per_band||1,a=n.ordinal_mode||0,o=e instanceof V?e:this.int(e),s=t instanceof V?t:this.int(t);n.autoTransform&&(!o.isGMT&&!o.isPBA&&a===0&&(o=this.goldenMatrixTransform(o,{maxBins:r,...n})),!s.isLucas&&a===0&&(s=this.lucasMatrixTransform(s,{maxBins:r,...n})));let c=this.builder.mwnGoldenMultiply(o.ref,s.ref,{maxBins:r,words_per_band:i,ordinal_mode:a,...n}),l=new dn(this,c,[1]);return l.isPBA=!1,l.isGoldenSpectrum=!0,l.maxBins=r,l.defaultInputs={...o.defaultInputs||{},...s.defaultInputs||{}},l}goldenMulMWN(e,t,n={}){return this.mwnGoldenMultiply(e,t,n)}goldenMaterialize(e,t={}){let n=e instanceof V?e:this.int(e),r=t.maxBins||n.maxBins||this.builder.options.limbCount*32||1024,i=!!((n.isGMT||n.isPBA)&&!n.isGoldenSpectrum)||!!t.isBitpacked,a=t.input_mode===void 0?+!!i:Number(t.input_mode),o=this.builder.goldenMaterialize(n.ref,{maxBins:r,input_mode:a,...t}),s=new dn(this,o,[1]);return s.isPBA=!1,s.isGoldenSpectrum=!1,s.maxBins=r,s.defaultInputs={...n.defaultInputs||{}},s}gMaterialize(e,t={}){return this.goldenMaterialize(e,t)}materialize(e,t={}){return this.goldenMaterialize(e,t)}toMWN(e,t={}){return this.goldenMaterialize(e,t)}mwnGoldenDivide(e,t,n={}){if(e instanceof B||t instanceof B){let n=e instanceof B?e:B.fromDorf(P.fromBigInt(e)),r=t instanceof B?t:B.fromDorf(P.fromBigInt(t));return n.goldenDiv(r)}if(e instanceof P||t instanceof P){let r=e instanceof P?e:P.fromBigInt(e),i=t instanceof P?t:P.fromBigInt(t),a=r.goldenDiv(i);return n.withRemainder?a:a.quotient}let r=n.maxBins||this.builder.options.limbCount*32||1024,i=e instanceof V?e:this.int(e),a=t instanceof V?t:this.int(t),o=!!(i.isGMT||i.isPBA||n.isGMTA),s=!!(a.isGMT||a.isPBA||a.isLucas||n.isGMTB),c=n.ordinal_mode;c===void 0&&(c=!o&&!s?0:!o&&s?2:o&&s?3:4);let l=n.return_remainder||+!!n.withRemainder,u=this.builder.mwnGoldenDivide(i.ref,a.ref,{maxBins:r,ordinal_mode:c,return_remainder:l,...n}),d=new dn(this,u,[1]);return d.isPBA=!1,d.maxBins=r,d.defaultInputs={...i.defaultInputs||{},...a.defaultInputs||{}},d}goldenDivMWN(e,t,n={}){return this.mwnGoldenDivide(e,t,n)}fib(e){return(e instanceof V?e:this.int(e)).fp().sub(this.fp(2n)).gExp()}async dorf(e,t=`phi`){let n=typeof e==`bigint`||typeof e==`number`?BigInt(e):await(e instanceof V?e:this.int(e)).compute().then(t=>this._extractBigInt(t,e.type===`FP`)),r=[];if(t===`phi`)for(;n>0n;){let e=this.fp(n),t=await e.gLog().compute().then(e=>this._extractBigInt(e,!0))+2n;r.push(t);let i;i=t<=1n?1n:await e.gLog().gExp().compute().then(e=>this._extractBigInt(e,!0)),i===0n&&(i=n),n-=i}else if(t===2n||t===2)for(;n>0n;){let e=this.fp(n).log2(this.fp(0n)).floor(),t=await e.compute().then(e=>this._extractBigInt(e,!0));r.push(t);let i=await e.exp2(this.fp(0n)).round().compute().then(e=>this._extractBigInt(e,!0));n-=i}else throw Error(`dorf: arbitrary basis not yet fully implemented, use 'phi' or 2.`);return r.map(e=>e.toString())}factor(e,t=1n){let n=BigInt(e),r=BigInt(t),i=[this._cpuFib(r),this._cpuFib(r+1n)],a=[this._cpuFib(n-r-1n),this._cpuFib(n-r)],o=[a[0]*i[0],a[1]*i[1]],s=this._cpuFib(n);return{factors:i.map(e=>this.int(e)),terms:a.map(e=>this.int(e)),summerands:o.map(e=>this.int(e)),fb:this.int(s)}}mwnPisanoMod(e,t=5,n={}){let r=e instanceof V?e:this.int(e),i=!!(r.isGoldenSpectrum||n.isGoldenSpectrum),a=!!((r.isGMT||r.isPBA)&&!i)||!!n.isGMT,o=n.ordinal_mode===void 0?i?3:a?2:0:Number(n.ordinal_mode),s=this.builder.options.limbCount||8,c=Math.max(s*32||1024,Number(t)+2),l=n.maxBins||(r.maxBins?Math.max(r.maxBins,c):c),u=this.builder.mwnPisanoMod(r.ref,Number(t),{ordinal_mode:o,maxBins:l,...n}),d=new dn(this,u,[1]);return d.isPBA=!1,d.isGoldenSpectrum=!0,d.maxBins=l,d.defaultInputs={...r.defaultInputs||{}},d}mwnAdic(e,t=5,n=8,r={}){let i=e instanceof V?e:this.int(e),a=!!(i.isGoldenSpectrum||r.isGoldenSpectrum),o=!!((i.isGMT||i.isPBA)&&!a)||!!r.isGMT,s=r.ordinal_mode===void 0?a?3:o?2:0:Number(r.ordinal_mode),c=this.builder.options.limbCount||8,l=Math.max(1,Math.min(Number(n),c)),u=r.maxBins||i.maxBins||c*32||1024,d=this.builder.mwnAdic(i.ref,Number(t),l,{ordinal_mode:s,maxBins:u,...r}),f=new dn(this,d,[1]);return f.isPBA=!1,f.adicBase=BigInt(t),f.adicDigits=l,f.defaultInputs={...i.defaultInputs||{}},f}pisanoMod(e,t,n={}){if(e instanceof V||n.asTensor)return this.mwnPisanoMod(e,t,n);let r=typeof e==`bigint`?e:BigInt(e),i=typeof t==`bigint`?t:BigInt(t);if(i<=2n){if(i===1n||i===2n)return 0n;throw Error(`Base index for pisanoMod must be >= 3`)}if(r<0n){let e=-r,t=this.pisanoMod(e,i);return t===0n||(e&1n)==1n?t:this._cpuFib(i)-t}let a=(i&1n)==1n,o=r%(a?i<<2n:i<<1n),s=o%i;if(s===0n)return 0n;let c=o/i;if(c===0n)return this._cpuFib(s);if(a){if(c===2n)return this._cpuFib(i)-this._cpuFib(s);let e=i-s,t=this._cpuFib(e);return(c===1n?(s&1n)==1n:(s&1n)==0n)?t:this._cpuFib(i)-t}else{let e=i-s,t=this._cpuFib(e);return(e&1n)==1n?t:this._cpuFib(i)-t}}gMod(e,t,n={}){return this.pisanoMod(e,t,n)}async gmod(e,t,n={}){return e instanceof V||n.asTensor?this.mwnPisanoMod(e,t,n):n.gpu?(await this.mwnPisanoMod(this.int(e),t,n).toBigInt()).toString():this.pisanoMod(e,t).toString()}_bitLengthBigInt(e){let t=e<0n?-e:e;return t===0n?0:t.toString(2).length}_detectFibonacciIndex(e){let t=BigInt(e);if(t<2n)return null;if(t===2n)return 3n;if(t===3n)return 4n;if(t===5n)return 5n;let n=this._bitLengthBigInt(t),r=BigInt(Math.max(6,Math.floor((n-1)/.6943))),i=BigInt(Math.ceil((n+3)/.6942));for(;r<=i;){let e=r+i>>1n,n=this._cpuFib(e);if(n===t)return e;n<t?r=e+1n:i=e-1n}return null}_isProbablePrime(e){let t=BigInt(e);if(t<2n)return!1;let n=[2n,3n,5n,7n,11n,13n,17n,19n,23n,29n,31n,37n];for(let e of n){if(t===e)return!0;if(t%e===0n)return!1}let r=t-1n,i=0n;for(;(r&1n)==0n;)r>>=1n,i++;for(let e of n){if(e>=t)break;let n=this.modPow(e,r,t);if(n===1n||n===t-1n)continue;let a=!0;for(let e=1n;e<i;e++)if(n=n*n%t,n===t-1n){a=!1;break}if(a)return!1}return!0}_pollardRhoBrent(e,t=5e5){if((e&1n)==0n)return 2n;if(this._isProbablePrime(e))return e;let n=0;for(let r=1n;r<64n;r++){let i=2n,a=1n,o=1n,s=1n,c=2n,l=2n,u=128n;for(;s===1n;){l=i;for(let t=0n;t<a;t++)i=(i*i+r)%e;let d=0n;for(;d<a&&s===1n;){c=i;let f=u<a-d?u:a-d;for(let a=0n;a<f;a++){i=(i*i+r)%e;let a=l>i?l-i:i-l;if(o=o*a%e,n++,n>=t)return null}s=this._gcdBigInt(o,e),d+=u}a<<=1n}if(s===e)do{c=(c*c+r)%e;let i=l>c?l-c:c-l;if(s=this._gcdBigInt(i,e),n++,n>=t)return null}while(s===1n);if(s>1n&&s<e)return s}return null}_factorBigInt(e,t=5e5){let n=BigInt(e),r=new Map,i=(e,t=1n)=>r.set(e,(r.get(e)||0n)+t);if(n<=1n)return r;let a=0n;for(;(n&1n)==0n;)n>>=1n,a++;a>0n&&i(2n,a);for(let e=3n;e<=10000n&&e*e<=n;e+=2n)if(n%e===0n){let t=0n;for(;n%e===0n;)n/=e,t++;i(e,t)}if(n===1n)return r;let o=[n];for(;o.length>0;){let e=o.pop();if(e===1n)continue;if(this._isProbablePrime(e)){i(e,1n);continue}let n=this._pollardRhoBrent(e,t);if(!n||n===e)throw Error(`pisanoPeriod: integer factorization exceeded Pollard-rho step budget (${t}) on ${this._bitLengthBigInt(e)}-bit composite cofactor`);o.push(n),o.push(e/n)}return r}_fibPairMod(e,t){let n=BigInt(t);if(n===1n)return[0n,0n];let r=BigInt(e);if(r===0n)return[0n,1n%n];let i=0n,a=r;for(;a>1n;)a>>=1n,i+=1n;let o=0n,s=1n;for(let e=i;e>=0n;e--){let t=((s<<1n)-o%n+n)%n,i=o*t%n,a=(o*o+s*s)%n;(r>>e&1n)==0n?(o=i,s=a):(o=a,s=(i+a)%n)}return[o,s]}_phiFrobeniusExponent(e){if(e===2n)return 3n;if(e===3n)return 8n;if(e===5n)return 20n;let t=e%5n;return t===1n||t===4n?e-1n:2n*(e+1n)}_pisanoPeriodPrime(e,t=5e5){if(e===2n)return 3n;if(e===3n)return 8n;if(e===5n)return 20n;if(this._pisanoCache||=new Map,this._pisanoCache.has(e))return this._pisanoCache.get(e);let n=this._phiFrobeniusExponent(e),r=this._factorBigInt(n,t);for(let[t]of r.entries())for(;n%t===0n;){let r=n/t,[i,a]=this._fibPairMod(r,e);if(i===0n&&a===1n)n=r;else break}return this._pisanoCache.set(e,n),n}pisanoPeriod(e,t=null,n=1,r={}){if(t!==null){let e=BigInt(t),r=BigInt(n);if(e<=2n)return 1n;let i=this._cpuFib(e);return(e===3n?3n:(e&1n)==0n?2n*e:4n*e)*i**(r-1n)}let i=BigInt(e);if(i<=0n)return 0n;if(i===1n)return 1n;if(this._pisanoCache||=new Map,this._pisanoCache.has(i))return this._pisanoCache.get(i);let a=this._detectFibonacciIndex(i);if(a!==null){let e=a===3n?3n:(a&1n)==0n?2n*a:4n*a;return this._pisanoCache.set(i,e),e}let o=r.maxRhoSteps||5e5,s=r.knownPrimeBase?BigInt(r.knownPrimeBase):null,c=i,l;if(s!==null&&s>1n&&c%s===0n&&this._isProbablePrime(s)){let e=0n;for(;c%s===0n;)c/=s,e++;l=c>1n?this._factorBigInt(c,o):new Map,l.set(s,(l.get(s)||0n)+e)}else l=this._factorBigInt(c,o);let u=1n;for(let[e,t]of l.entries()){let n=this._pisanoPeriodPrime(e,o);if(t>1n){let r=e;for(let i=2n;i<=t;i++){r*=e;let[t,i]=this._fibPairMod(n,r);(t!==0n||i!==1n)&&(n*=e)}}u=u/this._gcdBigInt(u,n)*n}return this._pisanoCache.set(i,u),u}fibMod(e,t,n=null){let r=BigInt(t);if(r===1n)return 0n;let i=BigInt(e);if(n!==null&&r===this._cpuFib(BigInt(n)))return this.pisanoMod(i,BigInt(n));if(i===0n)return 0n;if(i<0n){let e=-i,[t]=this._fibPairMod(e,r);return(e&1n)==1n?t:(r-t)%r}return i===1n||i===2n?1n%r:this._fibPairMod(i,r)[0]}gTowerMod(e,t,n=null,r=1,i={}){let a=BigInt(t);if(a===1n)return 0n;if(!e||e.length===0)throw Error(`gTowerMod requires non-empty indices array`);let o=n!==null&&BigInt(r)===1n;if(e.length===1)return this.fibMod(BigInt(e[0]),a,o?n:null);let s=i.knownPrimeBase?BigInt(i.knownPrimeBase):null;if(e.length===2&&n===null&&s!==null&&a===s**BigInt(r)&&this._isProbablePrime(s)){let t=this._phiFrobeniusExponent(s)*s**(BigInt(r)-1n),n=this.fibMod(BigInt(e[0]),t),i=BigInt(e[1]);return n=((n+i)%t+t)%t,this.fibMod(n,a)}let c=[a],l=a,u=n===null?null:this._cpuFib(BigInt(n));for(let t=0;t<e.length-1;t++){if(t===0&&n!==null)l=this.pisanoPeriod(l,n,r,i);else if(u!==null&&u>1n&&l%u===0n){let e=0n,t=l;for(;t%u===0n;)t/=u,e++;let r=this.pisanoPeriod(u**e,n,e,i),a=this.pisanoPeriod(t,null,1,i);l=a/this._gcdBigInt(a,r)*r}else l=this.pisanoPeriod(l,null,1,i);if(c.push(l),l===1n)break}let d=BigInt(e[0]);for(let t=1;t<e.length;t++){let n=BigInt(e[t]),r=c[Math.min(e.length-t,c.length-1)];d=this.fibMod(d,r),d=r>0n?((d+n)%r+r)%r:d+n}return this.fibMod(d,a,o?n:null)}modInverse(e,t){let n=BigInt(t);if(n===1n)return 0n;let r=n,i=(BigInt(e)%n+n)%n,a=0n,o=1n;for(;i!==0n;){let e=r/i,t=r-e*i;r=i,i=t;let n=a-e*o;a=o,o=n}if(r!==1n)throw Error(`modInverse: ${e} and ${t} are not coprime (gcd = ${r})`);return(a%n+n)%n}_gcdBigInt(e,t){let n=e<0n?-e:e,r=t<0n?-t:t;for(;r!==0n;){let e=n%r;n=r,r=e}return n}_evalAdicOperand(e,t,n,r,i={}){if(Array.isArray(e))return this.gTowerMod(e,t,n,r,i);if(e&&typeof e==`object`&&e.tower)return this.gTowerMod(e.tower,t,n,r,i);if(e&&typeof e==`object`&&Array.isArray(e.zeckendorf)){let a=n!==null&&BigInt(r)===1n,o=Number(r),s=n!==null&&BigInt(n)>=3n,c=!a&&s?this.pisanoPeriod(t,n,r,i):0n,l=0n,u=[];for(let d of e.zeckendorf){if(Array.isArray(d)){l=(l+this.gTowerMod(d,t,n,r,i))%t;continue}let e=BigInt(d);if(e===0n||s&&this.gValuation(e,n)>=o)continue;if(a){l=(l+this.pisanoMod(e,n))%t;continue}if(e<0n){l=(l+this.fibMod(e,t,null))%t;continue}let f=c>0n?e%c:e;f>0n&&u.push(f)}if(u.length>0){u.sort((e,t)=>e<t?-1:+(e>t));let e=0n,n=0n,r=1n%t;for(let i=0;i<u.length;i++){let a=u[i],o=a-e;if(o>0n){if(o<=16n){let e=Number(o);for(let i=0;i<e;i++){let e=(n+r)%t;n=r,r=e}}else{let[e,i]=this._fibPairMod(o,t),a=(i-e+t)%t,s=(n*a+r*e)%t,c=(n*e+r*i)%t;n=s,r=c}e=a}l=(l+n)%t}}return l}return(BigInt(e)%t+t)%t}_adicDivide(e,t,n,r,i,a={}){let o=n**BigInt(i),s=this._evalAdicOperand(t,o,r,i,a);if(this._gcdBigInt(s,o)===1n)return this._evalAdicOperand(e,o,r,i,a)*this.modInverse(s,o)%o;let c=i+4,l=n**BigInt(c),u=this._evalAdicOperand(e,l,r,c,a),d=this._evalAdicOperand(t,l,r,c,a),f=this._gcdBigInt(d,l);if(f===l||u%f!==0n)throw Error(`Adic division failed: denominator valuation g=${f} does not divide numerator (${u%f})`);let p=u/f,m=d/f,h=l/f;return p*this.modInverse(m,h)%h%o}gAdic(e,t=5n,n=7,r={}){let i=BigInt(t);if(e instanceof V||r.asTensor){let t=i<=2n?1n:this._cpuFib(i);return this.mwnAdic(e,Number(t),Number(n),{...r,k_base:Number(i)})}if(i<=2n)return{base:1n,digits:Array(n).fill(0n),residue:0n,trailingZeros:n};let a=this._cpuFib(i),o=a**BigInt(n),s=0n;s=e&&typeof e==`object`&&e.num!==void 0&&e.den!==void 0?this._adicDivide(e.num,e.den,a,i,n,r):this._evalAdicOperand(e,o,i,n,r);let c=[],l=s,u=0,d=!0;for(let e=0;e<n;e++){let e=l%a;c.push(e),d&&(e===0n?u++:d=!1),l/=a}return{base:a,k:i,digits:c,residue:s,modulus:o,trailingZeros:u}}pAdic(e,t=5n,n=7,r={}){let i=BigInt(t);if(i<=1n)throw Error(`pAdic base p must be >= 2`);let a=r.fkIdx===void 0?this._detectFibonacciIndex(i):r.fkIdx;if(e instanceof V||r.asTensor){let t=r.k_base===void 0?a===null?0:Number(a):Number(r.k_base);return this.mwnAdic(e,Number(i),Number(n),{...r,k_base:t})}let o=i**BigInt(n),s=a===null?{...r,knownPrimeBase:i}:r,c=0n;c=e&&typeof e==`object`&&e.num!==void 0&&e.den!==void 0?this._adicDivide(e.num,e.den,i,a,n,s):this._evalAdicOperand(e,o,a,n,s);let l=[],u=c,d=0,f=!0;for(let e=0;e<n;e++){let e=u%i;l.push(e),f&&(e===0n?d++:f=!1),u/=i}return{base:i,digits:l,residue:c,modulus:o,trailingZeros:d}}reconstructAdic(e,t){let n=BigInt(t),r=0n,i=1n;for(let t of e)r+=BigInt(t)*i,i*=n;return r}gValuation(e,t=3n){let n=BigInt(t);if(n<3n)throw Error(`gValuation requires k_base_index >= 3`);if(Array.isArray(e)&&e.length>1&&e.slice(1).every(e=>BigInt(e)===0n)){let t=e.length,r=BigInt(e[0]);if(n===3n&&r%6n==0n){let e=0,n=r<0n?-r:r;for(;n>0n&&(n&1n)==0n;)e++,n>>=1n;return e+2*t}let i=this.gValuation(r,n);if(i>0){let e=this.pisanoPeriod(n);if(this._cpuFib(n),r%e===0n)return i+(t-1)}}let r=BigInt(Array.isArray(e)?e[0]:e),i=r<0n?-r:r;if(i===0n)return 1/0;if(n===3n){if(i%3n!=0n)return 0;if(i%6n==3n)return 1;let e=0,t=i;for(;(t&1n)==0n;)e++,t>>=1n;return 2+e}if(i%n!==0n)return 0;let a=this._cpuFib(n),o=i/n,s=1;for(;o>0n&&o%a===0n;)s++,o/=a;return s}modPow(e,t,n){let r=BigInt(n);if(r===1n)return 0n;let i=(BigInt(e)%r+r)%r,a=BigInt(t),o=1n;for(;a>0n;)(a&1n)==1n&&(o=o*i%r),i=i*i%r,a>>=1n;return o}_parseGoldenLadderSpec(e,t,n){if(e&&typeof e==`object`&&e.v!==void 0){let t=BigInt(e.u??1n),r=Number(e.v);if(t===0n)return{isZero:!0};if(t<0n&&(t=-t),r<=0)return{isZero:!1,divisibleByK:!1,N:t};for(;t>0n&&t%n===0n;)r++,t/=n;return{isZero:!1,divisibleByK:!0,u:t,v:r}}let r=BigInt(e);if(r===0n)return{isZero:!0};let i=r<0n?-r:r;if(i%t!==0n)return{isZero:!1,divisibleByK:!1,N:i};let a=i/t,o=1,s=a;for(;s>0n&&s%n===0n;)o++,s/=n;return{isZero:!1,divisibleByK:!0,u:s,v:o}}_gTrimUV(e,t,n,r,i){let a=+(e===3n&&r>=2),o=r+a;if(i<=0)return{trimmedZeros:o,startDigitIndex:o,firstNonZeroDigit:0n,significantDigits:[],trimmedResidue:0n,base:t};let s=i+a,c=t**BigInt(s),l=this._cpuFib(e-1n),u=s+Math.max(10,Math.ceil(Math.log2(s+4))+4),d=4n*c,f=1n;for(let e=1n;e<=BigInt(u);e++)f*=e;let p=c*f,m=r>=1?this.modPow(t,BigInt(r-1),p):1n,h=n%p*m%p,g=n%d*this.modPow(t,BigInt(r-1),d)%d,_=0n,v=1n;for(let e=1;e<=u;e++){let r=BigInt(e);e>1&&(v*=r-1n);let i=1n;for(let e=1n;e<r;e++)i*=h-e;let a=(i/v%c+c)%c,o=t**BigInt(e-1),s=this._gcdBigInt(r,o),u=o/s%c,f=r/s,p=this.modInverse(f%c,c),m=((g-r)%d+d)%d,y=this.modPow(l,m,c),b=this._cpuFib(r)%c,x=n%c*a%c*u%c*p%c*y%c*b%c;_=(_+x)%c}a>0&&(_/=t**BigInt(a));let y=t**BigInt(i),b=_%y,x=[],S=b;for(let e=0;e<i;e++)x.push(S%t),S/=t;return{trimmedZeros:o,startDigitIndex:o,firstNonZeroDigit:x[0]??0n,significantDigits:x,trimmedResidue:b,base:t}}_gSignatureLength(e,t,n){return n<=0?0:e===3n||t%3n==0n||t%8n==0n?Math.max(1,2*n-1):e===5n?2*n+1:t%2n==0n&&n<=2?n===1?1:2:2*n}gTrimAndStream(e,t=13n,n=4){let r=BigInt(t),i=Number(n),a=this._cpuFib(r),o=this._parseGoldenLadderSpec(e,r,a);if(o.isZero)return{trimmedZeros:i,startDigitIndex:0,firstNonZeroDigit:0n,significantDigits:Array(i).fill(0n),trimmedResidue:0n,base:a};if(!o.divisibleByK){let e=this.gAdic({zeckendorf:[o.N]},r,i);return{trimmedZeros:0,startDigitIndex:0,firstNonZeroDigit:e.digits[0],significantDigits:e.digits,trimmedResidue:e.residue,base:a}}return this._gTrimUV(r,a,o.u,o.v,i)}*gStreamSignificantDigits(e,t=13n,n=8){let r=this.gTrimAndStream(e,t,n);for(let e=0;e<n;e++)yield{position:r.trimmedZeros+e,trimmedZeros:r.trimmedZeros,digit:r.significantDigits[e]}}gUniversalSignature(e=13n,t=8){let n=BigInt(e),r=Number(t),i=this._cpuFib(n),a=2*Math.max(4,r)+5,o=this._gTrimUV(n,i,1n,a,r);return{k:n,base:i,digits:o.significantDigits,residue:o.trimmedResidue}}gAnalyzeBoundaries(e,t=13n){let n=BigInt(t),r=this._cpuFib(n),i=this._parseGoldenLadderSpec(e,n,r);if(i.isZero||!i.divisibleByK)return{zeroBoundary:0,signatureLength:0,innovationBoundary:0,latestSignatureAddition:[],postSignatureFirstDiff:null,postSignatureDeviationDigits:[]};let{u:a,v:o}=i,s=o+ +(n===3n&&o>=2),c=this._gSignatureLength(n,r,o),l=s+c,u=null;if(c>=2&&c<=64){let e=this._gTrimUV(n,r,a,o+200,c).significantDigits;u=[e[c-2],e[c-1]]}else c===1&&(u=[this._gTrimUV(n,r,a,o+200,1).significantDigits[0]]);let d;if(this._gcdBigInt(r,6n)===1n&&n%2n==1n&&a%2n==1n&&n!==5n){let e=r*r,t=(o-1)%2==0?1n:r%4n,n=a%4n*t%4n==1n?1n:-1n,i=a%e,s=i*i%e*i%e,c=this.modInverse(24n%e,e),l=(n*-5n*s*c%e+e)%e;d=[l%r,l/r]}else if(c<=96){let e=c+2,t=r**BigInt(e),i=this._gTrimUV(n,r,a,o,e).trimmedResidue,s=this._gTrimUV(n,r,a,o+200,e).trimmedResidue,l=r*r,u=(i-s+t)%t/r**BigInt(c)%l;d=[u%r,u/r]}else d=[0n,0n];return{zeroBoundary:s,signatureLength:c,innovationBoundary:l,latestSignatureAddition:u,postSignatureDeviationDigits:d}}gZoneWindow(e,t=7n,n=16,r=`raw`){let i=BigInt(t),a=Number(n),o=this._cpuFib(i),s=this._parseGoldenLadderSpec(e,i,o);if(s.isZero)return{base:o,k:i,digits:Array(a).fill(0n),startDigitIndex:0,zeroBoundary:a,signatureLength:0,innovationBoundary:a,zoneMode:r,isAsymptoticDelta:!1};if(!s.divisibleByK)return{base:o,k:i,digits:this.gAdic({zeckendorf:[s.N]},i,a).digits,startDigitIndex:0,zeroBoundary:0,signatureLength:0,innovationBoundary:0,zoneMode:`raw`,isAsymptoticDelta:!1};let{u:c,v:l}=s,u=l+ +(i===3n&&l>=2),d=this._gSignatureLength(i,o,l),f=u+d;if(r===`raw`){if(u>=a)return{base:o,k:i,digits:Array(a).fill(0n),startDigitIndex:0,zeroBoundary:u,signatureLength:d,innovationBoundary:f,zoneMode:r,isAsymptoticDelta:!1};let e=a-u,t=this._gTrimUV(i,o,c,l,e);return{base:o,k:i,digits:[...Array(u).fill(0n),...t.significantDigits],startDigitIndex:0,zeroBoundary:u,signatureLength:d,innovationBoundary:f,zoneMode:r,isAsymptoticDelta:!1}}if(r===`zone2`)return{base:o,k:i,digits:this._gTrimUV(i,o,c,l,a).significantDigits,startDigitIndex:u,zeroBoundary:u,signatureLength:d,innovationBoundary:f,zoneMode:r,isAsymptoticDelta:!1};if(d<=72)return{base:o,k:i,digits:this._gTrimUV(i,o,c,l,d+a).significantDigits.slice(d,d+a),startDigitIndex:f,zeroBoundary:u,signatureLength:d,innovationBoundary:f,zoneMode:r,isAsymptoticDelta:!1};let p=o**BigInt(a),m=(l-1)%2==0?1n:o%4n,h=c%4n*m%4n==1n?1n:-1n,g=c%p;g*g%p*g%p;let _=this._gcdBigInt(24n,o**4n),v=24n/_,y=p*_,b=this.modInverse(v%y,y),x=(h*-5n*((c%y)**3n%y)%y*b%y+y)%y%p,S=[],C=x;for(let e=0;e<a;e++)S.push(C%o),C/=o;return{base:o,k:i,digits:S,startDigitIndex:f,zeroBoundary:u,signatureLength:d,innovationBoundary:f,zoneMode:r,isAsymptoticDelta:!0}}_resolveDLBackend(e={},t=`DeepLearning`){let n=e?.backend??`cpu`;if(n!==`cpu`)throw Error(`${t}: backend '${n}' is reserved for upcoming MWN WebGPU kernels; use backend: 'cpu'.`);return n}goldenBoltzmann(e=784,t=3136,n={}){let r=this._resolveDLBackend(n,`goldenBoltzmann`);return new ge(e,t,{...n,backend:r})}boltzmann(e=784,t=3136,n={}){return this.goldenBoltzmann(e,t,n)}boltzmannSuperpose(e,t={}){this._resolveDLBackend(t,`boltzmannSuperpose`);let{deconflicted:n=!0,trackGains:r=null,...i}=t;return n?ge.superposeDeconflicted(e,{trackGains:r,...i}):ge.superpose(e,r)}goldenSigmoid(e,t=F[13],n={}){return this._resolveDLBackend(n,`goldenSigmoid`),me(e,t)}fwht(e,t={}){this._resolveDLBackend(t,`fwht`);let{order:n=1,inPlace:r=!1}=t,i=r&&e instanceof Int32Array?e:Int32Array.from(e);return n<=1?Te(i):Ee(i,n)}fibonacciHadamard(e,t=2,n={}){return this.fwht(e,{...n,order:t})}encodeHadamard(e,t=16,n={}){this._resolveDLBackend(n,`encodeHadamard`);let{order:r=1,waveform:i=!1}=n;return r<=1&&!i?Oe(e,t):De(e,t,Math.max(1,r))}decodeHadamard(e,t={}){this._resolveDLBackend(t,`decodeHadamard`);let{order:n=1,numClasses:r=10,slotOffset:i=1,ternary:a=!1}=t;if(n<=1)return ke(e,{numClasses:r,slotOffset:i,ternary:a});let o=Int32Array.from(e);Ee(o,n);let s=new Int32Array(r),c=0,l=-2147483648;for(let e=0;e<r;e++){let t=o[e+i];s[e]=t,t>l&&(l=t,c=e)}return{predictedClass:c,peakScore:l,scores:s,spectrum:o}}multiScaleReceptiveFields(e=28,t={}){return this._resolveDLBackend(t,`multiScaleReceptiveFields`),Ae(e)}goldenKanSpline(e,t=_e,n=ve,r={}){if(this._resolveDLBackend(r,`goldenKanSpline`),typeof e==`number`)return ye(e,t,n);let i=new Int32Array(e.length);for(let r=0;r<e.length;r++)i[r]=ye(e[r],t,n);return i}kanSpline(e,t=_e,n=ve,r={}){return this.goldenKanSpline(e,t,n,r)}goldenKanCurve(e=_e,t=ve,n={}){return this._resolveDLBackend(n,`goldenKanCurve`),new xe(e,t)}goldenWindowSoftmax(e,t={}){return this._resolveDLBackend(t,`goldenWindowSoftmax`),be(e,t.gapScale)}peelKanChords(e,t,n={}){return this._resolveDLBackend(n,`peelKanChords`),Ce(e,t,n)}weightlessSelfAttention(e,t={}){return this._resolveDLBackend(t,`weightlessSelfAttention`),He(e,t)}qkvCurvature(e,t={}){return this.weightlessSelfAttention(e,t)}golayCodebook(e=10,t={}){return this._resolveDLBackend(t,`golayCodebook`),Re(e)}golayEncode(e,t={}){return this._resolveDLBackend(t,`golayEncode`),Ne(e)}golaySyndrome(e,t={}){return this._resolveDLBackend(t,`golaySyndrome`),Pe(e)}_extractPooledCurvature(e,t,n){let r=t*t,i=t>>1,a=i*i,o=He(e,{activation:n,passes:1,dim:t}),s=new Uint8Array(a*4);if(o.activeTokens<=1)return s;let c=0;for(let e=0;e<r;e++)o.magMap[e]>c&&(c=o.magMap[e]);if(c<=0)return s;let l=Math.max(1,c*F[8]/F[11]|0);for(let e=0;e<t;e++){let n=e>>1;for(let r=0;r<t;r++){let c=e*t+r;if(o.magMap[c]>=l){let e=n*i+(r>>1);o.dxMap[c]>=0?s[e]=1:s[a+e]=1,o.dyMap[c]>=0?s[a*2+e]=1:s[a*3+e]=1}}}return s}trainUnifiedClassifier(e,t={}){let n=this._resolveDLBackend(t,`trainUnifiedClassifier`),r=e.length;if(r<1||r>15)throw Error(`trainUnifiedClassifier supports 1..15 classes per 16-slot Hadamard window (got ${r}).`);let i=t.dim??28,a=i*i,o=i>>1,s=o*o,c=t.hiddenSize??3136,l=t.deconflicted??!0,u=t.qkvActivation??`relu_cone`,d=u!==`none`,f=t.fibHadamardOrder??4,p=t.useKan??!0,m=t.kanPasses??3,h=t.quantumPos??F[19],g=t.inhibQuantum??F[8],_=t.seed??4e3,v=Ae(i),y=v.length;if(c%y!==0)throw Error(`hiddenSize (${c}) must be divisible by ${y}.`);let b=c/y|0,x=Re(Math.max(10,r)),S=v.map(e=>{let t=new Set;for(let n=0;n<e.length;n++){let r=e[n],a=(r/i|0)>>1,c=r%i>>1;for(let e=0;e<4;e++)t.add(e*s+a*o+c)}return new Int32Array(Array.from(t).sort((e,t)=>e-t))}),C=(e,t)=>t===0?e:C(t,e%t),w=e=>{if(e<=1)return 1;for(let t=F[11];t>=1;t--){let n=t%e;if(n>0&&C(n,e)===1)return n}return 1},T=Array(r);for(let t=0;t<r;t++){let n=e[t]||[],r=De(t+1,16,f),o=f<=1?F[10]:1,s=x.encodeClass(t),c=d?n.map(e=>this._extractPooledCurvature(e,i,u)):null,l=Array(y);for(let e=0;e<y;e++){let i=v[e],u=S[e],f=Math.max(13,g*a/i.length|0),p=F[6],m=[],y=(_|0)+t*F[12]+e*987|0,x=new Uint8Array(b);for(let e=0;e<n.length;e++){let t=n[e],r=0;for(let e=0;e<i.length;e++)t[i[e]]>0&&r++;if(r<5)continue;y=y+2654435769|0;let a=y;a=Math.imul(a^a>>>16,2246822507);let o=(a>>>0)%b;for(let e=0;e<b;e++){let t=(o+e*89)%b;if(!x[t]){o=t,x[t]=1;break}}let s=new Int16Array(i.length),l=h/r|0;for(let e=0;e<i.length;e++)s[e]=t[i[e]]>0?l:-f;let g=null;if(d){let t=c[e],n=0;for(let e=0;e<u.length;e++)t[u[e]]>0&&n++;let r=n>=3?F[17]/n|0:0;g=new Int16Array(u.length);for(let e=0;e<u.length;e++)g[e]=t[u[e]]>0?r:-p}m.push({rawCol:o,patchW:s,curvW:g})}l[e]={cols:m,wave16:r,waveScale:o,ecc24:s}}T[t]={classId:t,banks:l}}let E=Array(y);for(let e=0;e<y;e++){let t=v[e],n=S[e],i=t.length,o=n.length,s=Math.max(13,g*a/i|0),c=F[6],u=new Int32Array(i*b),f=d?new Int32Array(o*b):null,p=new Int32Array(16*b),m=new Int32Array(24*b),_=new Int16Array(b),y=new Int16Array(b).fill(-1);if(l){let t=b/2|0,n=w(t),a=[],l=0;for(let t=0;t<r;t++)T[t].banks[e].cols.length>l&&(l=T[t].banks[e].cols.length);for(let t=0;t<l;t++)for(let n=0;n<r;n++){let r=T[n].banks[e].cols;t<r.length&&a.push({c:n,bank:T[n].banks[e],col:r[t]})}let g=0;for(let e=0;e<a.length;e++){let{c:r,bank:s,col:c}=a[e],l=-1;if(g<t){let e=((c.rawCol>>1)+r*n)%t;for(;_[e<<1]>0;)e=(e+n)%t;l=e<<1,g++,y[l]=r}else if(g<b){let e=((c.rawCol>>1)+(r+5)*n)%t,i=-1;for(let a=0;a<t;a++){let a=(e<<1)+1;if(a<b&&_[a]===0){i<0&&(i=a);let e=y[a-1],t=a+1<b?y[a+1]:-1;if(e!==r&&t!==r){l=a;break}}e=(e+n)%t}l<0&&(l=i),g++,y[l]=r}else{let e=-2147483648;l=0;for(let t=0;t<b;t++){let n=_[t];if(n===0||y[t]!==r)continue;let a=0;for(let e=0;e<i;e++)a+=Math.imul(c.patchW[e],u[e*b+t]/n|0);if(d&&c.curvW)for(let e=0;e<o;e++)a+=Math.imul(c.curvW[e],f[e*b+t]/n|0);a>e&&(e=a,l=t)}}_[l]++;for(let e=0;e<i;e++)u[e*b+l]+=c.patchW[e];if(d&&c.curvW)for(let e=0;e<o;e++)f[e*b+l]+=c.curvW[e];for(let e=0;e<16;e++)p[e*b+l]+=s.wave16[e]*s.waveScale;for(let e=0;e<24;e++)m[e*b+l]+=s.ecc24[e]>0?55:-55}for(let e=0;e<b;e++){let t=_[e];if(t<=1)continue;let n=0;for(let r=0;r<i;r++){let i=u[r*b+e]/t|0;i>0&&(n+=i)}for(let r=0;r<i;r++){let i=u[r*b+e]/t|0;u[r*b+e]=i>0&&n>0?Math.max(1,i*h/n|0):i<0?Math.max(-s,i):-(s>>1||1)}if(d){let n=0;for(let r=0;r<o;r++){let i=f[r*b+e]/t|0;i>0&&(n+=i)}for(let r=0;r<o;r++){let i=f[r*b+e]/t|0;f[r*b+e]=i>0&&n>0?Math.max(1,i*F[17]/n|0):i<0?Math.max(-c,i):-(c>>1||1)}}for(let n=0;n<16;n++)p[n*b+e]=p[n*b+e]/t|0;for(let n=0;n<24;n++)m[n*b+e]=m[n*b+e]/t|0}}else for(let t=0;t<r;t++){let n=T[t].banks[e];for(let e of n.cols){let r=e.rawCol%b;_[r]=1,y[r]=y[r]===-1?t:-2;for(let t=0;t<i;t++)u[t*b+r]+=e.patchW[t];if(d&&e.curvW)for(let t=0;t<o;t++)f[t*b+r]+=e.curvW[t];for(let e=0;e<16;e++)p[e*b+r]+=n.wave16[e]*n.waveScale;for(let e=0;e<24;e++)m[e*b+r]+=n.ecc24[e]>0?55:-55}}E[e]={bankW:b,slotPatch:u,slotCurv:f,slotWave:p,slotEcc:m,slotCount:_,slotOwner:y}}return{backend:n,numClasses:r,dim:i,hiddenSize:c,deconflicted:l,qkvActivation:u,fibHadamardOrder:f,useKan:p,kanPasses:m,codebook:x,receptiveFields:v,curvRfIndices:S,compiledBanks:E}}inferUnifiedClassifier(e,t,n={}){this._resolveDLBackend({backend:n.backend??e?.backend??`cpu`},`inferUnifiedClassifier`);let r=n.trackGains??null,{numClasses:i,dim:a,qkvActivation:o,fibHadamardOrder:s,useKan:c,kanPasses:l,codebook:u,receptiveFields:d,curvRfIndices:f,compiledBanks:p}=e,m=o!==`none`,h=m?this._extractPooledCurvature(t,a,o):null,g=s>=4?7:0,_=d.length,v=l>1?3:7,y=new Int32Array(i),b=new Int32Array(24),x=0;for(let e=0;e<_;e++){let n=d[e],a=f[e],{bankW:o,slotPatch:u,slotCurv:_,slotWave:S,slotEcc:C,slotCount:w,slotOwner:T}=p[e],E=new Int32Array(o);for(let e=0;e<n.length;e++)if(t[n[e]]>0){let t=e*o;for(let e=0;e<o;e++)E[e]=E[e]+u[t+e]|0}if(m&&_){for(let e=0;e<a.length;e++)if(h[a[e]]>0){let t=e*o;for(let e=0;e<o;e++)E[e]=E[e]+_[t+e]|0}}let D=new Uint8Array(o),O=!1;for(let e=0;e<o;e++)if(w[e]>0){let t=T[e],n=r&&t>=0?r[t]|0:1;n>0&&(E[e]=Math.imul(E[e],n),D[e]=1,O=!0)}if(!O)continue;let ee=new Uint8Array(o),te=new Int32Array(16),ne=!1;for(let e=0;e<l;e++){let t=0;for(let e=0;e<o;e++)D[e]&&!ee[e]&&E[e]>t&&(t=E[e]);if(t<=0)break;ne=!0;let n=t*F[11]/F[12]|0,r=[];for(let e=0;e<o;e++)D[e]&&!ee[e]&&E[e]>=n&&r.push(e);r.sort((e,t)=>E[t]-E[e]);let i=new Uint8Array(o),a=Se[Math.min(e,Se.length-1)],s=0;for(let e=0;e<r.length&&s<v;e++){let t=r[e];if(!i[t]){i[t]=1,t>0&&(i[t-1]=1),t+1<o&&(i[t+1]=1),ee[t]=1,s++;let e=1;if(c){let n=m?E[t]*F[17]/F[18]|0:E[t];e=Math.max(1,ye(n,_e,a))}for(let n=0;n<16;n++)te[n]=te[n]+Math.imul(S[n*o+t],e)|0;for(let n=0;n<24;n++)b[n]=b[n]+Math.imul(C[n*o+t],e)|0}}}if(!ne)continue;x++;let re=new Int32Array(16);if(c)for(let e=0;e<16;e++)re[e]=te[e]>>g;else for(let e=0;e<16;e++)re[e]=te[e]>0?1:-1;s<=1?Te(re):Ee(re,s);let ie=new Int32Array(i);for(let e=0;e<i;e++)ie[e]=re[e+1];let ae=be(ie);for(let e=0;e<i;e++)y[e]=y[e]+ae[e]|0}if(x===0)return{predictedClass:-1,goodEnough:!1,scores:y,ecc:{ok:!1,status:`SILENT`,errorsCorrected:-1,classId:-1},rawEccBits:new Uint8Array(24)};let S=Uint8Array.from(b,e=>+(e>0)),C=u.decodeBits(S),w=-1,T=0;for(let e=0;e<i;e++)(!r||r[e]>0)&&y[e]>T&&(T=y[e],w=e);let E=C.ok&&C.classId<i&&(!r||r[C.classId]>0),D=E&&T>0&&C.classId===w;return{predictedClass:E?C.classId:w,goodEnough:D,scores:y,ecc:C,rawEccBits:S}}cspPackStateWord(e=0,t=0,n=0,r={}){return this._resolveDLBackend(r,`cspPackStateWord`),Ge(e,t,n)}cspDecodeStateWord(e,t={}){this._resolveDLBackend(t,`cspDecodeStateWord`);let n=typeof e==`bigint`?e:BigInt(e);return{fixed:Ke(n),sampled:qe(n),ray:Je(n),collision:Ye(n),constants:{F_A:L,F_B:I,F_C:We}}}cspEvaluateStateWords(e,t,n,r,i={}){return this._resolveDLBackend(i,`cspEvaluateStateWords`),Qe(e,t,n,r)}cspInduceBlindGraph(e,t,n={}){return this._resolveDLBackend(n,`cspInduceBlindGraph`),$e(e,t)}cspExtractCliques(e,t,n,r={}){return this._resolveDLBackend(r,`cspExtractCliques`),et(e,t,n)}cspInduceRelations(e,t={}){this._resolveDLBackend(t,`cspInduceRelations`);let{minOpportunities:n=12}=t;return rt(e,n)}cspCompileProjection(e,t,n,r={}){return this._resolveDLBackend(r,`cspCompileProjection`),it(e,t,n)}cspBoardRayKey(e,t,n,r){return nt(e,t,n,r)}cspSolve(e,t={}){return this._resolveDLBackend(t,`cspSolve`),at(e,t)}cspSolveMaze(e,t,n={}){return this._resolveDLBackend(n,`cspSolveMaze`),ot(e,t)}cspSynthesizeLogicLoop(e=`adder`,t={}){this._resolveDLBackend(t,`cspSynthesizeLogicLoop`);let{maxSolutions:n=4}=t;return ht(e,n)}cspEvaluateLogicLoop(e,t,n,r={}){this._resolveDLBackend(r,`cspEvaluateLogicLoop`);let{bitWidth:i=8,task:a=`adder`}=r;return mt(e,t,n,i,a)}},V=class e{constructor(e,t,n){this.api=e,this.ref=t,this.shape=n,this.size=n.reduce((e,t)=>e*t,1),this.defaultInputs={},this.isPBA=!1}_coerce(t){return t instanceof e?t:this.type===`FP`?this.api.fp(t):this.api.int(t)}async compute(e={},t=1){let n={...this.defaultInputs||{},...e};return this.api.compute(this.ref,n,t)}min(t){let n=t instanceof e?t:this.type===`FP`?this.api.fp(t):this.api.int(t),r=this.api.builder.min(this.ref,n.ref,this.size);return new this.constructor(this.api,r,this.shape)}max(t){let n=t instanceof e?t:this.type===`FP`?this.api.fp(t):this.api.int(t),r=this.api.builder.max(this.ref,n.ref,this.size);return new this.constructor(this.api,r,this.shape)}msb(){let e=this.api.builder.msb(this.ref,this.size),t=this.api.int(0n).constructor;return new t(this.api,e,this.shape)}lsb(){let e=this.api.builder.lsb(this.ref,this.size),t=this.api.int(0n).constructor;return new t(this.api,e,this.shape)}goldenMatrixTransform(e={}){return this.api.goldenMatrixTransform(this,e)}gmt(e={}){return this.goldenMatrixTransform(e)}lucasMatrixTransform(e={}){return this.api.lucasMatrixTransform(this,e)}lmt(e={}){return this.lucasMatrixTransform(e)}fmt(e={}){return this.lucasMatrixTransform(e)}bandedLucasMultiply(e,t={}){return this.api.bandedLucasMultiply(this,e,t)}bandedMul(e,t={}){return this.bandedLucasMultiply(e,t)}mwnGoldenMultiply(e,t={}){return this.api.mwnGoldenMultiply(this,e,t)}goldenMulMWN(e,t={}){return this.mwnGoldenMultiply(e,t)}goldenMul(e,t={}){return this.mwnGoldenMultiply(e,t)}gMul(e,t={}){return this.mwnGoldenMultiply(e,t)}gmul(e,t={}){return this.mwnGoldenMultiply(e,t)}pbaGoldenMul(e,t={}){return this.api.pbaGoldenMul(this,e,t)}legacyGMul(e,t={}){return this.pbaGoldenMul(e,t)}mwnGoldenDivide(e,t={}){return this.api.mwnGoldenDivide(this,e,t)}goldenDivMWN(e,t={}){return this.mwnGoldenDivide(e,t)}goldenDiv(e,t={}){return this.mwnGoldenDivide(e,t)}gDiv(e,t={}){return this.mwnGoldenDivide(e,t)}gdiv(e,t={}){return this.mwnGoldenDivide(e,t)}pbaGoldenDiv(e,t={}){return this.api.pbaGoldenDiv(this,e,t)}legacyGDiv(e,t={}){return this.pbaGoldenDiv(e,t)}mwnAdic(e=5,t=8,n={}){return this.api.mwnAdic(this,e,t,n)}gAdic(e=5,t=7,n={}){return this.api.gAdic(this,e,t,n)}pAdic(e=5,t=7,n={}){return this.api.pAdic(this,e,t,n)}mwnPisanoMod(e=5,t={}){return this.api.mwnPisanoMod(this,e,t)}pisanoMod(e=5,t={}){return this.api.mwnPisanoMod(this,e,t)}gMod(e=5,t={}){return this.api.mwnPisanoMod(this,e,t)}gmod(e=5,t={}){return this.api.mwnPisanoMod(this,e,t)}goldenMaterialize(e={}){return this.api.goldenMaterialize(this,e)}gMaterialize(e={}){return this.api.goldenMaterialize(this,e)}materialize(e={}){return this.api.goldenMaterialize(this,e)}toMWN(e={}){return this.api.goldenMaterialize(this,e)}},dn=class e extends V{constructor(e,t,n){super(e,t,n),this.type=`INT`}fp(){let e=1n<<BigInt(this.api.builder.options.fpBits),t=this.api.int(e),n=this.api.builder.mul(this.ref,t.ref,this.size);return new fn(this.api,n,this.shape,this.api.builder.options.fpBits)}add(t){let n=t instanceof V?t:this.api.int(t);if(this.size>1&&n.size===1)return new e(this.api,this.api.builder.matrixAddScalar(this.ref,n.ref,this.size),this.shape);if(this.size!==n.size)throw Error(`Shape mismatch in IntTensor add`);return new e(this.api,this.api.builder.add(this.ref,n.ref,this.size),this.shape)}sub(t){let n=t instanceof V?t:this.api.int(t);if(this.size!==n.size)throw Error(`Shape mismatch in IntTensor sub`);return new e(this.api,this.api.builder.subtract(this.ref,n.ref,this.size),this.shape)}mul(t){let n=this._coerce(t);return new e(this.api,this.api.builder.mul(this.ref,n.ref,this.size),this.shape)}div(t){let n=this._coerce(t);return new e(this.api,this.api.builder.div(this.ref,n.ref,this.size),this.shape)}lucasMultiply(e,t={}){return this.api.pbaGoldenMul(this,e,t)}lucasMul(e,t={}){return this.lucasMultiply(e,t)}pbaGoldenMul(e,t={}){return this.api.pbaGoldenMul(this,e,t)}legacyGMul(e,t={}){return this.pbaGoldenMul(e,t)}goldenMul(e,t={}){return this.api.mwnGoldenMultiply(this,e,t)}gMul(e,t={}){return this.api.mwnGoldenMultiply(this,e,t)}gmul(e,t={}){return this.api.mwnGoldenMultiply(this,e,t)}lucasDivide(e,t={}){return this.api.pbaGoldenDiv(this,e,t)}lucasDiv(e,t={}){return this.lucasDivide(e,t)}pbaGoldenDiv(e,t={}){return this.api.pbaGoldenDiv(this,e,t)}legacyGDiv(e,t={}){return this.pbaGoldenDiv(e,t)}goldenDiv(e,t={}){return this.api.mwnGoldenDivide(this,e,t)}gDiv(e,t={}){return this.api.mwnGoldenDivide(this,e,t)}gdiv(e,t={}){return this.api.mwnGoldenDivide(this,e,t)}async toDigits(e=null,t={}){let n=await this.compute(t),r=n;n&&n.data?r=n.data:Array.isArray(n)&&n.length>0&&typeof n[0]==`object`&&(r=n[0].results||n[0][Object.keys(n[0])[0]]||n[0]);let i=e===null?this.adicDigits||this.api.builder.options.limbCount||8:Number(e);return Array.from(r.slice(0,i),e=>BigInt(e))}async toBigInt(e={}){if(this.adicBase){let t=await this.toDigits(this.adicDigits,e);return this.api.reconstructAdic(t,this.adicBase)}let t=await this.compute(e);return this.isGoldenSpectrum?this.api.decodeGoldenSpectrum(t):this.api._extractBigInt(t,!1,this.isPBA)}square(){return new e(this.api,this.api.builder.square(this.ref,this.size),this.shape)}pow(t){return new e(this.api,this.api.builder.pow(this.ref,t),this.shape)}modExp(t,n){let r=t instanceof V?t:this.api.int(t),i=n instanceof V?n:this.api.int(n);return new e(this.api,this.api.builder.modExp(this.ref,r.ref,i.ref),this.shape)}T(){if(this.shape.length!==2)throw Error(`Transpose requires a 2D tensor`);let t=this.api.builder.transpose(this.ref,this.shape[0],this.shape[1]);return new e(this.api,t,[this.shape[1],this.shape[0]])}lg(){return this.fp().lg()}gxp(){return this.fp().gxp()}gLog(){return this.fp().gLog()}gExp(){return this.fp().gExp()}},fn=class e extends V{constructor(e,t,n,r=64){super(e,t,n),this.type=`FP`,this.fractionalBits=r}add(t){let n=t instanceof V?t:this.api.fp(t);if(this.size>1&&n.size===1)return new e(this.api,this.api.builder.matrixAddScalar(this.ref,n.ref,this.size),this.shape);if(this.size!==n.size)throw Error(`Shape mismatch in FPTensor add`);return new e(this.api,this.api.builder.add(this.ref,n.ref,this.size),this.shape)}sub(t){let n=t instanceof V?t:this.api.fp(t);if(this.size!==n.size)throw Error(`Shape mismatch in FPTensor sub`);return new e(this.api,this.api.builder.subtract(this.ref,n.ref,this.size),this.shape)}fp(){return this}mul(t){let n=t instanceof V?t:this.api.fp(t);if(this.size!==n.size)throw Error(`Shape mismatch in FPTensor mul`);let r=this.api.builder.fpMultiply(this.ref,n.ref,this.size);return new e(this.api,r,this.shape,this.fractionalBits)}square(){let t=this.api.builder.fpSquare(this.ref,this.size);return new e(this.api,t,this.shape,this.fractionalBits)}div(t){let n=t instanceof V?t:this.api.fp(t);if(this.size!==n.size)throw Error(`Shape mismatch in FPTensor div`);return new e(this.api,this.api.builder.fpDivide(this.ref,n.ref),this.shape)}matMul(t){if(!(t instanceof e))throw Error(`matMul operand must be an FPTensor`);if(this.shape.length!==2||t.shape.length!==2)throw Error(`matMul requires 2D tensors`);if(this.shape[1]!==t.shape[0])throw Error(`Shape mismatch: ${this.shape} x ${t.shape}`);let n=this.shape[0],r=this.shape[1],i=t.shape[1],a=this.api.builder.matMul(this.ref,t.ref,n,r,i);return new e(this.api,a,[n,i])}T(){if(this.shape.length!==2)throw Error(`Transpose requires a 2D tensor`);let t=this.api.builder.transpose(this.ref,this.shape[0],this.shape[1]);return new e(this.api,t,[this.shape[1],this.shape[0]])}round(){return new e(this.api,this.api.builder.fpRound(this.ref),this.shape,this.api.builder.options.fpBits)}floor(){return new e(this.api,this.api.builder.fpFloor(this.ref),this.shape,this.api.builder.options.fpBits)}ceil(){return new e(this.api,this.api.builder.fpCeil(this.ref),this.shape,this.api.builder.options.fpBits)}exp(t){let n=t instanceof V?t:this.api.fp(t);return new e(this.api,this.api.builder.exp(this.ref,n.ref),this.shape)}exp2(t){let n=t instanceof V?t:this.api.fp(t);return new e(this.api,this.api.builder.fpExp2(this.ref,n.ref),this.shape)}log2(t){let n=t instanceof V?t:this.api.fp(t);return new e(this.api,this.api.builder.fpLog2(this.ref,n.ref),this.shape)}lg(){this.api._ensureGoldenConstants();let e=this.log2(this.api.fp(0n));return(this.api.goldenInvLog2Phi?e.mul(this.api.goldenInvLog2Phi):e.div(this.api.goldenLog2Phi)).sub(this.api.goldenC)}gxp(){return this.api._ensureGoldenConstants(),this.add(this.api.goldenC).mul(this.api.goldenLog2Phi).exp2(this.api.fp(0n))}gLog(){return this.lg().floor()}gExp(){return this.gxp().round()}lucasMultiply(e,t={}){return this.api.pbaGoldenMul(this,e,t)}lucasMul(e,t={}){return this.lucasMultiply(e,t)}pbaGoldenMul(e,t={}){return this.api.pbaGoldenMul(this,e,t)}legacyGMul(e,t={}){return this.api.pbaGoldenMul(this,e,t)}goldenMul(e,t={}){return this.api.mwnGoldenMultiply(this,e,t)}gMul(e,t={}){return this.api.mwnGoldenMultiply(this,e,t)}gmul(e,t={}){return this.api.mwnGoldenMultiply(this,e,t)}lmt(e={}){return this.api.lucasMatrixTransform(this,e)}fmt(e={}){return this.api.lucasMatrixTransform(this,e)}lucasDivide(e,t={}){return this.api.pbaGoldenDiv(this,e,t)}lucasDiv(e,t={}){return this.lucasDivide(e,t)}pbaGoldenDiv(e,t={}){return this.api.pbaGoldenDiv(this,e,t)}legacyGDiv(e,t={}){return this.pbaGoldenDiv(e,t)}goldenDiv(e,t={}){return this.api.mwnGoldenDivide(this,e,t)}gDiv(e,t={}){return this.api.mwnGoldenDivide(this,e,t)}gdiv(e,t={}){return this.api.mwnGoldenDivide(this,e,t)}goldenMatrixTransform(e={}){return this.api.goldenMatrixTransform(this,e)}gmt(e={}){return this.goldenMatrixTransform(e)}async toBigInt(e={}){let t=await this.compute(e);return this.api._extractBigInt(t,!0,this.isPBA)}};typeof window<`u`&&(window.NumerakMathAPI=un);var pn=new un,mn=new Map,hn=new Map,gn=Math.log2((1+Math.sqrt(5))/2),_n=.5*Math.log2(5),vn=Math.log2(gn);function yn(e){let t=BigInt(e);if(t<0n&&(t=-t),t<=1n)return new Map;let n=t.toString();if(mn.has(n))return new Map(mn.get(n));let r=pn._factorBigInt(t);return mn.set(n,new Map(r)),new Map(r)}function bn(e){let t=e.toString();if(hn.has(t))return hn.get(t);let n=yn(pn.pisanoPeriod(e));return hn.set(t,n),n}function xn(e,t){for(let[n,r]of t.entries())r>(e.get(n)||0n)&&e.set(n,r)}function Sn(e){let t=new Map;for(let[n,r]of e.entries()){if(r<=0n)continue;let e=new Map(bn(n));r>1n&&e.set(n,(e.get(n)||0n)+(r-1n)),xn(t,e)}return t}function Cn(e){let t=1n;for(let[n,r]of e.entries())r>0n&&(t*=n**r);return t}function wn(e,t){return e===0n||t===0n?0n:e/pn._gcdBigInt(e,t)*t}function Tn(e){let t=BigInt(e);if(t===0n)return 2n;if(t===1n)return 1n;if(t<0n){let e=Tn(-t);return-t%2n==0n?e:-e}return pn._cpuFib(t+1n)+pn._cpuFib(t-1n)}function En(e,t,n,r=null,i=null){if(!Array.isArray(e)||e.length===0)throw Error(`evalTowerBasePower requires a non-empty tower array`);let a=Math.max(1,Math.trunc(n)),o=BigInt(a),s=BigInt(t),c=s**o,l=null;if(i!==null&&r===`g`&&i>=3){let e=BigInt(i);l=e===3n?3n:e%2n==0n?2n*e:4n*e}else if(i!==null&&r===`phi`&&i>=2){let e=BigInt(i);l=e%2n==1n?2n*e:4n*e}let u=Math.max(1,e.length-1),d;if(l!==null){d=[c];let e=1n,t=a;for(let n=0;n<u;n++){let n=e>1n?pn.pisanoPeriod(e):1n;t<=0?(e=n,t=0):t===1?(e=wn(n,l),t=0):(e=wn(n,l),--t);let r=t>0?e*s**BigInt(t):e;d.push(r)}}else{let e=yn(s),t=new Map;for(let[n,r]of e.entries())t.set(n,r*o);let n=[t],r=t;for(let e=0;e<u&&(r=Sn(r),n.push(r),r.size!==0);e++);d=n.map(Cn)}let f=d[1]||1n;if(e.length===1){let t=BigInt(e[0]),n=f>0n?(t%f+f)%f:t;return{residue:pn.fibMod(t,c),mod:c,topModPeriod:n,period1:f,exactZeroTower:t===0n}}let p=BigInt(e[0]);for(let t=1;t<e.length;t++){let n=BigInt(e[t]),r=d[Math.min(e.length-t,d.length-1)],i=pn.fibMod(p,r);p=r>0n?((i+n)%r+r)%r:i+n}return{residue:pn.fibMod(p,c),mod:c,topModPeriod:p,period1:f,exactZeroTower:!1}}function Dn(e,t,n,r,i,a){if(e===0n){for(let e=0;e<i;e++)a[r+e]=0n;return}if(i<=48){let n=e;for(let e=0;e<i;e++)a[r+e]=n%t,n/=t;return}let o=i>>1,s=n.get(o);s===void 0&&(s=t**BigInt(o),n.set(o,s));let c=e%s,l=e/s;Dn(c,t,n,r,o,a),Dn(l,t,n,r+o,i-o,a)}function On(e,t,n){let r=Array(n);if(n>96)Dn(e,t,new Map,0,n,r);else{let i=e;for(let e=0;e<n;e++)r[e]=i%t,i/=t}let i=0;for(;i<n&&r[i]===0n;)i++;let a=t<=9007199254740991n;return{digits:a?r.map(Number):r,bigDigits:r,trailingZeros:i,isSafeNum:a}}function kn(e,t,n,r){if(r<=0)return 0;let i=BigInt(t);if(e===`g`){if(i===3n){if(r===1)return 1;let e=Math.max(1,r-1);return Math.max(1,2*e-1)}return pn._gSignatureLength(i,n,r)}return n%6n==0n?r===1?0:2*r-1:n%3n==0n?Math.max(1,2*r-1):2*r}function An(e){return Math.round(e).toLocaleString(`en-US`)}function jn(e){if(e<9)return An(10**e);let t=Math.floor(e);return`${(10**(e-t)).toFixed(2)}e+${t}`}function Mn(e){let t=BigInt(e);if(t===0n)return 0n;if(t>0n)return pn._cpuFib(t);let n=-t,r=pn._cpuFib(n);return n%2n==1n?r:-r}function Nn(e){if(!Array.isArray(e)||e.length===0)return{exactBits:0,label:`0 bits`};let t=BigInt(e[0]),n=0;for(;n<e.length;){let r=t<0n?-t:t,i=n===e.length-1;if(r<=4096n){let r=Mn(t);if(i){let e=r<0n?-r:r,t=e===0n?0:e.toString(2).length;return{exactBits:t,label:`${t.toLocaleString(`en-US`)} bits`}}t=r+BigInt(e[n+1]),n++;continue}let a,o=r.toString(2).length;if(o<=52)a=Number(r)*gn-_n;else{let t=o-52,i=Number(r>>BigInt(t)),a=Math.log2(i)+t+vn;return Pn(e.length-1-n+1,a)}if(i){if(a<0xe8d4a51000){let e=Math.floor(a)+1;return{exactBits:e,label:`${e.toLocaleString(`en-US`)} bits`}}return{exactBits:null,label:`~${jn(a*Math.LOG10E*Math.LN2)} bits`}}let s=a+vn;return Pn(e.length-2-n+1,s)}return{exactBits:0,label:`0 bits`}}function Pn(e,t){let n=t<1e9?An(t):jn(t*Math.LOG10E*Math.LN2);return e===1?{exactBits:null,label:`~2^(${n}) bits`}:e===2?{exactBits:null,label:`~2^(2^${n}) bits`}:{exactBits:null,label:`~2↑↑${e+1} (${n}) bits`}}var Fn=[{id:`pisano24`,label:`G[24, 0, 0, 0]`,subtitle:`24-Cone Fixed Tower (v₁=5, v₂=9 in F₄=3)`,tower:[24,0,0,0],recommendedAdic:`g`,recommendedK:4},{id:`cone120`,label:`G[120, 0, 0, 0]`,subtitle:`Universal 120-Cone (F₈=21)`,tower:[120,0,0,0],recommendedAdic:`g`,recommendedK:8},{id:`staircase25`,label:`G[25, 0, 0, 0]`,subtitle:`5-Adic Staircase (F₅=5)`,tower:[25,0,0,0],recommendedAdic:`g`,recommendedK:5},{id:`phi_lucas48`,label:`G[48, 0, 0, 0]`,subtitle:`φ⁴-Lucas Cone (L₄=7)`,tower:[48,0,0,0],recommendedAdic:`phi`,recommendedK:4},{id:`perturbed`,label:`G[15, 3, 7, 0]`,subtitle:`Offset Perturbed 4-Tower (F₇=13)`,tower:[15,3,7,0],recommendedAdic:`g`,recommendedK:7}];function In(e){if(!Array.isArray(e)||e.length===0)return`F_0`;let t=`F_${e[0]}`;for(let n=1;n<e.length;n++){let r=Number(e[n]),i=r===0?``:r>0?`+${r}`:`${r}`;t=`F_{${t}${i}}`}return t}function Ln({tower:e=[24,0,0,0],adicKind:t=`g`,baseIndex:n=4,numDigits:r=48,bypassPrefix:i=!0}={}){let a=typeof performance<`u`?performance.now():Date.now(),o=(Array.isArray(e)&&e.length>0?e:[12]).map(e=>{let t=Number(e);return Number.isFinite(t)?Math.trunc(t):0}),s=t===`phi`?`phi`:`g`,c=Math.max(s===`phi`?2:3,Math.trunc(Number(n)||4)),l=Math.max(1,Math.trunc(Number(r)||48)),u=s===`phi`?Tn(c):pn._cpuFib(BigInt(c)),d=u.toString(),f=u<=BigInt(2**53-1)?Number(u):1/0,p=Math.max(48,l+16),m=En(o,u,p,s,c),h=On(m.residue,u,p);!m.exactZeroTower&&h.trailingZeros===p&&p<256&&(p=256,m=En(o,u,p,s,c),h=On(m.residue,u,p));let g=m.exactZeroTower,_=g?0:h.trailingZeros,v=g?0:kn(s,c,u,_),y=_+v,b=i?y:0,x=b+l;x>p&&(m=En(o,u,x,s,c),h=On(m.residue,u,x));let S=h.bigDigits,C=v>0?S.slice(_,Math.min(_+v,_+6)).map(e=>e.toString()):[],w=u>1n?u-1n:1n,T=h.isSafeNum?Number(w):0,E=S.slice(b,b+l).map((e,t)=>{let n=h.isSafeNum?T>0?Number(e)/T:0:Number(e*16777215n/w)/16777215,r=h.isSafeNum?Number(e):e.toString();return{offset:t,placeIndex:b+t,digit:r,normalized:n}}),D=Nn(o),O=(typeof performance<`u`?performance.now():Date.now())-a;return{tower:o,gNotation:`G[${o.join(`, `)}]`,nestedFormula:In(o),bitLengthLabel:D.label,adicKind:s,k:c,radix:Number.isFinite(f)?f:d,radixStr:d,baseSymbol:s===`phi`?`L_${c}`:`F_${c}`,isExactZero:g,v1Zeros:_,v2SigLen:v,v3Start:y,activeStart:b,bypassPrefix:i,v2Preview:C,numDigits:l,v3Digits:E,topIndexModPeriod:m.topModPeriod.toString(),elapsedMs:O}}var Rn=[[13,19,32],[27,77,137],[42,157,143],[233,168,59],[255,243,176]],zn=[[14,15,30],[72,46,145],[148,78,196],[76,194,224],[245,240,255]];function Bn(e,t){let n=Math.max(0,Math.min(1,e))*(t.length-1),r=Math.min(t.length-2,Math.floor(n)),i=n-r,a=t[r],o=t[r+1];return[Math.round(a[0]+(o[0]-a[0])*i),Math.round(a[1]+(o[1]-a[1])*i),Math.round(a[2]+(o[2]-a[2])*i)]}function Vn(e,t,n,r){if(e===0||e===`0`)return n===`hex`?[0,0,0]:[12,17,28];if(n===`hex`){let e=Math.max(0,Math.min(16777215,Math.round(t*16777215)));return[e>>16&255,e>>8&255,e&255]}return Bn(t,r===`phi`?zn:Rn)}function Hn(e,t,n){return`#`+[e,t,n].map(e=>e.toString(16).padStart(2,`0`)).join(``).toUpperCase()}function Un({standalone:e=!1}){let[t,n]=(0,b.useState)([24,0,0,0]),[r,i]=(0,b.useState)(0),[a,o]=(0,b.useState)(`g`),[s,c]=(0,b.useState)(4),[l,u]=(0,b.useState)(96),[d,f]=(0,b.useState)(12),[p,m]=(0,b.useState)(34),[h,g]=(0,b.useState)(!0),[_,v]=(0,b.useState)(`gold`),[y,S]=(0,b.useState)(!1),[C,w]=(0,b.useState)(!1),[T,D]=(0,b.useState)({x:20,y:56}),[O,ee]=(0,b.useState)(!1),[te,ne]=(0,b.useState)(0),[re,ie]=(0,b.useState)({w:1200,h:560}),ae=(0,b.useRef)(null),oe=(0,b.useRef)(null),k=(0,b.useRef)({cellPx:24,numCols:8,colLen:12}),A=(0,b.useRef)({active:!1,startX:0,startY:0,origX:0,origY:0}),se=a===`phi`?2:3,ce=Math.max(se,s),j=(0,b.useMemo)(()=>Ln({tower:t,adicKind:a,baseIndex:ce,numDigits:l,bypassPrefix:h}),[t,a,ce,l,h]);(0,b.useEffect)(()=>{let e=ae.current;if(!e||typeof ResizeObserver>`u`)return;let t=()=>{let t=e.getBoundingClientRect();t.width>40&&t.height>40&&ie({w:Math.max(120,Math.floor(t.width-18)),h:Math.max(240,Math.floor(t.height-18))})};t();let n=new ResizeObserver(t);return n.observe(e),()=>n.disconnect()},[y]);let M=(0,b.useMemo)(()=>{let e=Math.max(1,j.v3Digits.length),t=Math.max(1,d),n=Math.max(1,Math.ceil(e/t)),r=Math.max(1,Math.floor(Math.min(re.w/n,re.h/t))),i=Math.max(1,Math.min(p,r));return Math.max(n*i,t*i)>16384&&(i=Math.max(1,Math.floor(16384/Math.max(n,t)))),{total:e,colLen:t,numCols:n,cellPx:i}},[j.v3Digits.length,d,re.w,re.h,p]);(0,b.useEffect)(()=>{let e=oe.current;if(!e)return;let{colLen:t,numCols:n,cellPx:r}=M;k.current={cellPx:r,numCols:n,colLen:t};let i=j.v3Digits,o=n*r,s=t*r;if(r===1){e.width=n,e.height=t,e.style.width=`${n}px`,e.style.height=`${t}px`;let r=e.getContext(`2d`,{alpha:!1}),o=r.createImageData(n,t),s=new Uint32Array(o.data.buffer);s.fill(4279241480);for(let e=0;e<i.length;e++){let r=Math.floor(e/t),o=e%t,c=n-1-r,l=o;if(c<0||l>=t)continue;let u=i[e],[d,f,p]=Vn(u.digit,u.normalized,_,a);s[l*n+c]=255<<24|p<<16|f<<8|d}r.putImageData(o,0,0);return}let c=typeof window<`u`&&window.devicePixelRatio||1,l=Math.max(o*c,s*c)<=16384?c:1;e.width=Math.max(1,Math.round(o*l)),e.height=Math.max(1,Math.round(s*l)),e.style.width=`${o}px`,e.style.height=`${s}px`;let u=e.getContext(`2d`);u.setTransform(l,0,0,l,0,0),u.fillStyle=`#080b12`,u.fillRect(0,0,o,s);let d=r-+(r>=9),f=r>=18;f&&(u.font=`700 ${Math.max(9,Math.min(14,Math.floor(r*.36)))}px ui-monospace, SFMono-Regular, Menlo, monospace`,u.textAlign=`center`,u.textBaseline=`middle`);for(let e=0;e<i.length;e++){let o=Math.floor(e/t),s=e%t,c=(n-1-o)*r,l=s*r,p=i[e],[m,h,g]=Vn(p.digit,p.normalized,_,a);if(u.fillStyle=`rgb(${m}, ${h}, ${g})`,u.fillRect(c,l,d,d),e===0&&r>=6&&(u.strokeStyle=`#3fb950`,u.lineWidth=1.5,u.strokeRect(c+.75,l+.75,d-1.5,d-1.5)),f){let e=String(p.digit);e.length<=Math.max(2,Math.floor(r/7))&&(u.fillStyle=(.299*m+.587*h+.114*g)/255>.56?`#080c14`:`#f0f6fc`,u.fillText(e,c+d/2,l+d/2+.5))}}},[j.v3Digits,M,_,a]);let le=(0,b.useCallback)(e=>{let t=oe.current;if(!t)return;let n=t.getBoundingClientRect();if(n.width<=0||n.height<=0)return;let{numCols:r,colLen:i}=k.current,a=Math.max(0,Math.min(n.width-.001,e.clientX-n.left)),o=Math.max(0,Math.min(n.height-.001,e.clientY-n.top)),s=Math.floor(a/n.width*r),c=Math.floor(o/n.height*i),l=(r-1-s)*i+c;l>=0&&l<j.v3Digits.length&&ne(l)},[j.v3Digits.length]),N=e=>{y&&(e.target.closest(`button, select, input`)||(e.preventDefault(),A.current={active:!0,startX:e.clientX,startY:e.clientY,origX:T.x,origY:T.y},e.currentTarget.setPointerCapture?.(e.pointerId)))},ue=e=>{let t=A.current;t.active&&D({x:Math.max(6,Math.min(window.innerWidth-140,t.origX+(e.clientX-t.startX))),y:Math.max(6,Math.min(window.innerHeight-60,t.origY+(e.clientY-t.startY)))})},de=()=>{A.current.active=!1},fe=(e,t)=>{n(n=>{let r=n.slice();return r[e]=t,r}),i(e)},P=()=>{n(e=>[...e,0]),i(t.length)},F=()=>{if(t.length<=1)return;let e=t.length-1;n(t=>t.slice(0,e)),i(t=>Math.min(t,e-1))},pe=e=>{let t=Fn.find(t=>t.id===e.target.value);t&&(n(t.tower.slice()),t.recommendedAdic&&o(t.recommendedAdic),t.recommendedK&&c(t.recommendedK),ne(0))},me=j.v3Digits[Math.min(te,j.v3Digits.length-1)]||j.v3Digits[0],he=(0,b.useMemo)(()=>{if(!me)return`#000000`;let[e,t,n]=Vn(me.digit,me.normalized,_,a);return Hn(e,t,n)},[me,_,a]),ge=j.v3Start>0;return(0,x.jsx)(`div`,{className:`tower-v3-root ${e?`is-standalone`:``}`,children:(0,x.jsxs)(`div`,{className:`tower-v3-shell`,children:[(0,x.jsxs)(`section`,{className:`tv-control-hud ${y?`is-floating`:``}`,style:y?{left:`${T.x}px`,top:`${T.y}px`}:void 0,"aria-label":`Tower Adic Controls`,children:[(0,x.jsxs)(`div`,{className:`tv-hud-topbar`,onPointerDown:N,onPointerMove:ue,onPointerUp:de,onPointerCancel:de,children:[(0,x.jsxs)(`div`,{className:`tv-topbar-left`,children:[(0,x.jsx)(`span`,{className:`tv-g-expr`,title:j.nestedFormula,children:j.gNotation}),(0,x.jsxs)(`span`,{className:`tv-stat-pill bits`,title:`Estimated Base-2 bit length of the Superpower Tower value`,children:[`Base-2: `,j.bitLengthLabel]}),(0,x.jsx)(`button`,{type:`button`,className:`tv-stat-pill skip-btn ${h&&ge?`has-skip`:``}`,onClick:()=>g(e=>!e),title:`Click to toggle skipping leading trailing-zeros (v₁) and fixed universal signature digits (v₂) when the tower lands on a base multiple`,children:h?ge?`v₃ Skip ON: d_${j.v3Start} (${j.v1Zeros}z + ${j.v2SigLen}sig)`:`Start: d_0 (no prefix zeros)`:`Raw LSB: d_0${ge?` (${j.v1Zeros}z avail)`:``}`})]}),(0,x.jsxs)(`div`,{className:`tv-topbar-right`,children:[(0,x.jsxs)(`select`,{className:`tv-example-select`,defaultValue:``,"aria-label":`Load example tower`,onChange:pe,children:[(0,x.jsx)(`option`,{value:``,disabled:!0,children:`Examples…`}),Fn.map(e=>(0,x.jsxs)(`option`,{value:e.id,children:[e.label,` — `,e.subtitle]},e.id))]}),(0,x.jsx)(`button`,{type:`button`,className:`tv-mini-btn ${_===`hex`?`is-active`:``}`,onClick:()=>v(e=>e===`gold`?`hex`:`gold`),title:`Toggle color model between Golden Linear Ramp and 24-bit Hex ÷ Base`,children:_===`hex`?`Color: Hex÷B`:`Color: Linear`}),(0,x.jsx)(`button`,{type:`button`,className:`tv-mini-btn ${y?`is-active`:``}`,onClick:()=>{S(e=>!e),w(!1)},title:y?`Dock controls back above grid`:`Pop out controls to hover over grid`,children:y?`⊟ Dock`:`⧉ Float`}),y&&(0,x.jsx)(`button`,{type:`button`,className:`tv-mini-btn`,onClick:()=>w(e=>!e),title:C?`Expand controls`:`Minimize floating controls`,children:C?`▾`:`—`}),(0,x.jsx)(`button`,{type:`button`,className:`tv-mini-btn`,"aria-label":`Help`,onClick:()=>ee(e=>!e),children:`?`}),O&&(0,x.jsxs)(`div`,{className:`tv-help-popover`,role:`dialog`,"aria-label":`Viewer guide`,children:[(0,x.jsxs)(`p`,{children:[(0,x.jsx)(`strong`,{children:`Japanese Vertical Order:`}),` Digits start at the`,` `,(0,x.jsx)(`strong`,{children:`top-right`}),` cell and run `,(0,x.jsx)(`strong`,{children:`downward`}),` (top-to-bottom) along each vertical line; subsequent lines step `,(0,x.jsx)(`strong`,{children:`right-to-left`}),`.`]}),(0,x.jsxs)(`p`,{children:[(0,x.jsx)(`strong`,{children:`Endless Rotary Dials:`}),` Every dial spins continuously 360° with no upper cap (hold `,(0,x.jsx)(`code`,{children:`Shift`}),` for 10× speed, or double-click any dial number to type directly). As count or column height grows, cells shrink all the way down to `,(0,x.jsx)(`code`,{children:`1px`}),` pixels.`]}),(0,x.jsxs)(`p`,{children:[(0,x.jsxs)(`strong`,{children:[`Why `,(0,x.jsx)(`i`,{children:`v`}),(0,x.jsx)(`sub`,{children:`1`}),` / `,(0,x.jsx)(`i`,{children:`v`}),(0,x.jsx)(`sub`,{children:`2`}),` only appear on resonant towers:`]}),` `,`Most arbitrary tower indices are not divisible by `,(0,x.jsx)(`i`,{children:`k`}),`, so their LSB stream has no trailing zeros and starts immediately at `,(0,x.jsx)(`code`,{children:`d_0`}),`. When`,` `,(0,x.jsx)(`i`,{children:`k`}),` divides the top tower index (e.g. `,(0,x.jsx)(`code`,{children:`G[24, 0, 0, 0]`}),` in`,` `,(0,x.jsx)(`i`,{children:`F`}),(0,x.jsx)(`sub`,{children:`4`}),` = 3), `,(0,x.jsx)(`i`,{children:`v`}),(0,x.jsx)(`sub`,{children:`3`}),` mode automatically skips the`,` `,(0,x.jsx)(`i`,{children:`v`}),(0,x.jsx)(`sub`,{children:`1`}),` zeros and `,(0,x.jsx)(`i`,{children:`v`}),(0,x.jsx)(`sub`,{children:`2`}),` fixed signature digits.`]})]})]})]}),!C&&(0,x.jsxs)(`div`,{className:`tv-controls-main-row`,children:[(0,x.jsxs)(`div`,{className:`tv-squares-group`,"aria-label":`Tower index squares`,children:[t.map((e,t)=>{let n=t===0;return(0,x.jsxs)(b.Fragment,{children:[t>0&&(0,x.jsx)(`span`,{className:`tv-sq-arrow`,children:`→`}),(0,x.jsxs)(`div`,{className:`tv-tower-square ${n?`is-root`:``} ${r===t?`is-focused`:``}`,onClick:()=>i(t),children:[(0,x.jsxs)(`div`,{className:`tv-sq-top`,children:[(0,x.jsxs)(`span`,{children:[`t`,(0,x.jsx)(`sub`,{children:t})]}),!n&&e!==0?(0,x.jsx)(`button`,{type:`button`,className:`tv-sq-zero`,title:`Reset offset to 0`,onClick:e=>{e.stopPropagation(),fe(t,0)},children:`0`}):(0,x.jsx)(`span`,{children:n?`root`:`off`})]}),(0,x.jsx)(E,{compact:!0,size:48,value:e,min:n?0:-1/0,max:1/0,step:1,degreesPerStep:12,accent:n?`#f2cc60`:`#58a6ff`,displayValue:n?e:e>=0?`+${e}`:`${e}`,onFocusDial:()=>i(t),onChange:e=>fe(t,e)})]})]},t)}),(0,x.jsxs)(`div`,{className:`tv-sq-stack-btns`,children:[(0,x.jsx)(`button`,{type:`button`,className:`tv-mini-btn`,onClick:P,title:`Add tower square`,children:`+Sq`}),(0,x.jsx)(`button`,{type:`button`,className:`tv-mini-btn`,onClick:F,disabled:t.length<=1,title:`Remove last tower square`,children:`−Sq`})]})]}),(0,x.jsxs)(`div`,{className:`tv-dials-cluster`,children:[(0,x.jsxs)(`div`,{className:`tv-adic-switch-stack`,role:`tablist`,"aria-label":`Adic family`,children:[(0,x.jsxs)(`button`,{type:`button`,role:`tab`,"aria-selected":a===`g`,className:`tv-mode-pill g ${a===`g`?`is-active`:``}`,onClick:()=>o(`g`),children:[(0,x.jsx)(`i`,{children:`G`}),`-adic (`,(0,x.jsx)(`i`,{children:`F`}),(0,x.jsx)(`sub`,{children:(0,x.jsx)(`i`,{children:`k`})}),`)`]}),(0,x.jsxs)(`button`,{type:`button`,role:`tab`,"aria-selected":a===`phi`,className:`tv-mode-pill phi ${a===`phi`?`is-active`:``}`,onClick:()=>o(`phi`),children:[(0,x.jsx)(`i`,{children:`φ`}),`-adic (`,(0,x.jsx)(`i`,{children:`L`}),(0,x.jsx)(`sub`,{children:(0,x.jsx)(`i`,{children:`k`})}),`)`]})]}),(0,x.jsx)(E,{size:54,value:ce,min:se,max:1/0,step:1,degreesPerStep:14,accent:a===`phi`?`#bc8cff`:`#f2cc60`,label:`Base`,displayValue:a===`phi`?`L${ce}`:`F${ce}`,sublabel:`B=${j.radixStr.length>7?j.radixStr.slice(0,6)+`…`:j.radixStr}`,onChange:e=>c(e)}),(0,x.jsx)(E,{size:54,value:l,min:1,max:1/0,step:1,degreesPerStep:6,accent:`#3fb950`,label:`Digits`,displayValue:l,sublabel:`${j.elapsedMs.toFixed(1)}ms`,onChange:e=>u(e)}),(0,x.jsx)(E,{size:54,value:d,min:1,max:1/0,step:1,degreesPerStep:10,accent:`#58a6ff`,label:`Line (TTB)`,displayValue:d,sublabel:`${M.numCols} cols`,onChange:e=>f(e)}),(0,x.jsx)(E,{size:54,value:p,min:1,max:1/0,step:1,degreesPerStep:11,accent:`#e3b341`,label:`Max Px`,displayValue:`${M.cellPx}px`,sublabel:`cap ${p}px`,onChange:e=>m(e)})]})]})]}),(0,x.jsxs)(`section`,{className:`tv-canvas-stage-panel`,"aria-label":`LSB Digit Matrix`,children:[(0,x.jsxs)(`div`,{className:`tv-canvas-panel-bar`,children:[(0,x.jsx)(`span`,{children:me?(0,x.jsxs)(x.Fragment,{children:[`d`,(0,x.jsx)(`sub`,{children:me.placeIndex}),` = `,(0,x.jsx)(`strong`,{children:me.digit}),` ·`,` `,he,` · col `,Math.floor(me.offset/M.colLen)+1,` from right, row`,` `,me.offset%M.colLen+1,` down`]}):`—`}),(0,x.jsxs)(`span`,{children:[`↓ Top-to-Bottom (`,M.colLen,`/line) · ← Right-to-Left (`,M.numCols,` `,M.numCols===1?`line`:`lines`,` @ `,M.cellPx,`px)`]})]}),(0,x.jsx)(`div`,{ref:ae,className:`tv-canvas-scroll`,children:(0,x.jsx)(`canvas`,{ref:oe,className:`tv-tategaki-canvas`,onPointerMove:le,onClick:le})})]})]})})}y.createRoot(document.getElementById(`root`)).render((0,x.jsx)(b.StrictMode,{children:(0,x.jsx)(Un,{standalone:!0})}));