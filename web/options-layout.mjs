// The source illustration has its own area above the controls. Its old menu
// letters are not covered by a new button panel on top of the character.
export function optionsSceneLayout(width,height,{imageWidth=320,imageHeight=144}={}){
 const scale=Math.max(0,Math.min(width/imageWidth,height/imageHeight));
 const w=imageWidth*scale,h=imageHeight*scale;
 return {scale,x:(width-w)/2,y:Math.max(0,(height-h)/2),width:w,height:h};
}
export function drawOptionsScene({ctx,art,width,height,area}={}){
 const image=art.part('options-native-full-restored','screen')||art.part('options-native-full-decor','screen')||art.part('options-native-full-source','screen');
 if(!image)return null;
 const sky=art.part('pause-options-sky-sample','screen');
 if(sky)art.repeat(ctx,sky,0,0,width,height);
 if(!area?.height)return null;
 // Place the original artwork between the heading and buttons. The first
 // 48 source rows are empty sky, so they can extend behind the heading.
 const split=area.width<width*.75;
 const fit=optionsSceneLayout(split?area.width:width,area.height,{imageWidth:320,imageHeight:176});
 const p={scale:fit.scale,x:(split?area.left:0)+fit.x,y:area.top+fit.y-48*fit.scale,width:fit.width,height:224*fit.scale};
 ctx.drawImage(image,p.x,p.y,p.width,p.height);
 return p;
}
