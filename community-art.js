export function avatar(i){
 const [bg,fur,ink,accent]=[['#b3d8ff','#fffaf0','#2c405a','#609aed'],['#ffdecf','#fffbf3','#634033','#ee9680'],['#c5e6e2','#333f57','#fff6d3','#98cacc'],['#e0d4ff','#fdf8ff','#583e65','#bd87d9'],['#ffebbc','#eaa75e','#56382c','#fff4d7'],['#c7defc','#f9fdff','#324962','#7dafe9']][i]
 return `<span class="avatar"><svg viewBox="0 0 60 60"><path fill="${bg}" d="M0 0h60v60H0z"/><g transform="rotate(${[-9,10,-6,8,-12,5][i]} 30 30)" stroke="${i===2?'#293751':ink}" stroke-width="1.6" stroke-linejoin="round">
 <path fill="${accent}" d="M10 64Q12 43 30 44T50 64"/>
 <path fill="${fur}" d="${i===1||i===3?'M14 26C4 1 20-5 25 21L35 21C39-4 55 3 46 27C64 57-4 57 14 26Z':i===5?'M8 38Q4 24 22 22Q20 12 29 15Q41 7 43 22Q57 25 52 40Q49 52 31 51Q9 51 8 38Z':'M9 30L11 12Q12 8 25 19Q30 17 36 19Q50 8 50 13L51 31Q57 50 30 50T9 30Z'}"/>
 ${i===4?'<path fill="#fff3da" stroke="none" d="M10 33Q21 32 30 42Q40 32 50 33Q54 49 30 49T10 33"/>':''}
 ${i===0?'<path fill="#6d90c9" stroke="none" d="M12 13L24 19Q12 31 10 30Z"/><path fill="#5995df" d="M12 15Q26-4 43 16L41 19L12 22Z"/><circle fill="#fff" cx="28" cy="8" r="3"/>':''}
 <g stroke="none" fill="${ink}"><ellipse cx="21" cy="33" rx="2" ry="2.8"/><ellipse cx="39" cy="33" rx="2" ry="2.8"/></g>
 <path fill="none" stroke="${ink}" stroke-linecap="round" d="M26 37q2 4 4 0 2 4 4 0"/>
 <path stroke="#f39891" stroke-width="3.4" stroke-linecap="round" d="M14 38h3m26 0h3"/>
 ${i===1||i===3?'<path fill="'+accent+'" d="M36 22q-4-14 6-6 10-9 6 6l-6-3Z"/>':''}
 </g></svg></span>`
}
export const bookArt=`<svg aria-hidden="true" class="bookart" viewBox="0 0 190 115"><g fill="none" stroke="#956134" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round">
<circle cx="113" cy="55" r="48" fill="#e9ba78" opacity=".39" stroke="none"/>
<path d="M112 18a16 16 0 1 0 18 21a18 18 0 0 1-18-21Z" fill="#fff2b8"/>
<path d="M12 93C46 40 64 3 90 34s-31 55-17 17S173 20 169 78" stroke-dasharray="3 5" opacity=".6"/>
<g transform="translate(105 78) rotate(-9)"><path d="M-58 -3L0 9L52 -4L54 12L0 24L-60 10Z" fill="#a86a42"/><path d="M-54 -22Q-24 -24 0 -5Q21 -23 51 -22L55 6L0 19L-56 5Z" fill="#fff0cf"/>
<path d="M-48 -26Q-20 -25 0 -5Q20 -24 47 -25L52 2Q23 3 0 19Q-23 1 -53 2Z" fill="#fffbed"/><path d="M0 -5V18M-41 -18Q-24 -16 -8 -4M-42 -12Q-19 -6 -10 0M-43 -6Q-18 0 -11 5M7 -4Q21 -15 38 -17M9 1Q22 -9 41 -11M10 7Q21 -1 42 -4" opacity=".55"/><path d="M20 7l-1 20 6 -5 6 3 -2 -21Z" fill="#c67751"/></g>
<path d="M130 72Q141 38 183 24Q177 48 165 52L172 52Q159 64 130 72Z" fill="#fef6df"/><path d="M118 84L175 31M144 59L150 47M153 51L164 47"/>
<path d="M49 26l2 8 7 2 -7 2 -2 9 -2 -9 -7 -2 7 -2Z M144 4l1 6 6 1 -6 2 -1 6 -2 -6 -6 -2 6 -1Z" fill="#ffedaa"/></g></svg>`
