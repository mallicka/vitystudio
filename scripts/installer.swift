import AppKit
let canvas = NSImage(size: NSSize(width:660,height:380))
canvas.lockFocus()
NSColor(calibratedRed:0.94,green:0.96,blue:0.99,alpha:1).setFill()
NSRect(x:0,y:0,width:660,height:380).fill()
func title(_ text:String,_ y:CGFloat,_ size:CGFloat,_ weight:NSFont.Weight,_ color:NSColor) {
    let style=NSMutableParagraphStyle()
    style.alignment = .center
    (text as NSString).draw(in:NSRect(x:0,y:y,width:660,height:size*1.5),withAttributes:[.paragraphStyle:style,.font:NSFont.systemFont(ofSize:size,weight:weight),.foregroundColor:color])
}
let ink=NSColor(calibratedRed:0.09,green:0.16,blue:0.25,alpha:1)
let blue=NSColor(calibratedRed:0.12,green:0.43,blue:0.88,alpha:1)
title("Install VityStudio",298,27,.bold,ink)
title("Drag VityStudio to Applications, then open it from there.",272,15,.regular,ink)
let path=NSBezierPath()
path.move(to:NSPoint(x:290,y:183))
path.line(to:NSPoint(x:370,y:183))
path.move(to:NSPoint(x:353,y:200))
path.line(to:NSPoint(x:370,y:183))
path.line(to:NSPoint(x:353,y:166))
path.lineWidth=5
path.lineCapStyle = .round
path.lineJoinStyle = .round
blue.setStroke()
path.stroke()
canvas.unlockFocus()
try canvas.tiffRepresentation!.write(to:URL(fileURLWithPath:".build-tools/installer.tiff"))
