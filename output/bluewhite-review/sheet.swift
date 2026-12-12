import AppKit
let names = ["front","three","left","profile","rear","back","top","turn"]
let labels = ["正面","右前方","左前方","正侧面","右后方","背面","俯视","回头"]
let w = 1480, h = 3020
let bitmap = NSBitmapImageRep(bitmapDataPlanes:nil,pixelsWide:w,pixelsHigh:h,bitsPerSample:8,samplesPerPixel:4,hasAlpha:true,isPlanar:false,colorSpaceName:.deviceRGB,bytesPerRow:0,bitsPerPixel:0)!
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep:bitmap)!
NSGraphicsContext.current!.imageInterpolation = .high
NSColor(red:0.985,green:0.965,blue:0.936,alpha:1).setFill()
NSRect(x:0,y:0,width:w,height:h).fill()
for (i,name) in names.enumerated(){
 let img=NSImage(contentsOfFile:name+".png")!
 let x = 28 + 720*(i%2), y = h-28-748*(i/2)-696
 img.draw(in:NSRect(x:x,y:y,width:696,height:696))
 let label=String(format:"%02d   %@",i+1,labels[i])
 (label as NSString).draw(at:NSPoint(x:x+4,y:y-37),withAttributes:[.font:NSFont.systemFont(ofSize:22,weight:.medium),.foregroundColor:NSColor.brown])
}
NSGraphicsContext.current!.flushGraphics()
try bitmap.representation(using:.png,properties:[:])!.write(to:URL(fileURLWithPath:"angles.png"))
