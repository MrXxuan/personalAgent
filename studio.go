package main

import "strings"

type sketchRequest struct {
	Kind, Prompt, Source string
	Seconds              int
}

func (s sketchRequest) valid() bool {
	return (s.Kind == "game" || s.Kind == "video") && s.Seconds >= 1 && s.Seconds <= 30 && strings.TrimSpace(s.Prompt) != "" && len([]rune(s.Prompt)) <= 1000
}
func rulesFor(kind string) string {
	if kind == "film" {
		return filmRules
	}
	if kind != "studio" {
		return editorRules
	}
	return `你是小橘的创作工坊。只输出自包含、可直接运行的 JavaScript 源代码，不要 Markdown、HTML 或解释。遵守以下运行环境，不得执行工具、联网、访问本机、外部素材或环境信息。
只创作原创场景和角色。不要照搬受版权保护的游戏、角色、资产或电影场景，不为公众人物制作动画。若灵感涉及已有作品，保留通用机制和主题，自行设计不同的原创角色与画面。禁止未成年人性化、真实人体裸露内容。
必须定义顶层 function frame(ctx,t,dt,input,state) { ... }。画布恒为 960×540。每帧会清空画布，请完整重画。t 为秒，dt 是距上帧秒数，初始为 0。state 是跨帧保持的普通对象。input.x、input.y 是指针坐标，input.down 按住，input.pressed 本帧点击，input.keys.ArrowLeft、input.keys.ArrowRight、input.keys.Space 等是按键。不要使用 DOM、window、document、外部库、定时器、音频、eval、异步或自己启动帧循环。严禁网络、文件、存储和导入。
ctx 仅可写 Canvas 2D 属性 fillStyle/strokeStyle/font/textAlign/textBaseline/lineWidth/lineCap/lineJoin/globalAlpha/globalCompositeOperation/shadowBlur/shadowColor，支持 save/restore/scale/translate/rotate/beginPath/closePath/moveTo/lineTo/quadraticCurveTo/bezierCurveTo/arc/ellipse/rect/roundRect/fill/stroke/clip/fillRect/strokeRect/clearRect/fillText/strokeText/createLinearGradient/createRadialGradient 和渐变 addColorStop。不要读取 ctx.canvas 或像素，不要用 measureText、Path2D 和图片。每帧绘制调用不超过 9000 次。
kind 为 game 时做完整中文小游戏，点按即可开始，首帧有角色、场景、操作提示，可触控和键盘操作，含得分、结束及重新开始。kind 为 video 时做无需交互的原创短动画，全长 seconds 秒，以 t/seconds 编排镜头，连续运动，有前中后景、光影和物理细节，首帧就有画面。源码开头可用一行中文注释概括玩法或画面。控制在 5000 字符左右。`
}
