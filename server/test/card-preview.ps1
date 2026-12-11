Add-Type -AssemblyName System.Drawing

# 与 poker.js 里 SUIT_STYLE / SUIT_ICON 完全一致的配色与点阵, 放大 6 倍预览四种花色
$style = @{
  'S' = @{ ink='#e6eef8'; inner='#1d1d2e'; edge='#3a3a58' }
  'H' = @{ ink='#ff4d6a'; inner='#8c1030'; edge='#ff2d55' }
  'D' = @{ ink='#ffb03a'; inner='#5e3300'; edge='#ff9f1c' }
  'C' = @{ ink='#45d6a8'; inner='#0c3a30'; edge='#1ea882' }
}
$icon = @{
  'S' = @(0,8,62,127,62,8,28)
  'H' = @(54,127,127,62,28,8,0)
  'D' = @(8,28,62,127,62,28,8)
  'C' = @(40,62,127,62,28,8,0)
}
$ranks = @('S','H','D','C')
$S = 12   # 每世界像素 12 倍
$W = 24*$S; $H = 34*$S
$bmp = New-Object System.Drawing.Bitmap ($W*4 + 60), ($H + 40)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.Clear([System.Drawing.ColorTranslator]::FromHtml('#05080c'))
$g.InterpolationMode = 'NearestNeighbor'
$g.PixelOffsetMode = 'Half'

function Brush($hex){ New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml($hex)) }

$FONT = @{
  'A' = @(14,17,17,31,17,17,17)
  'K' = @(17,18,20,24,20,18,17)
  '1' = @(4,12,4,4,4,4,14)
  '0' = @(14,17,19,21,25,17,14)
}
function DrawGlyph($g,$bits,$x,$y,$sc,$brush){
  for($r=0;$r -lt 7;$r++){ for($c=0;$c -lt 5;$c++){ if($bits[$r] -band (16 -shr $c)){ $g.FillRectangle($brush, $x+$c*$sc, $y+$r*$sc, $sc, $sc) } } }
}

for($i=0;$i -lt 4;$i++){
  $su = $ranks[$i]; $st = $style[$su]
  $x = 12 + $i*($W+8); $y = 20
  $g.FillRectangle((Brush '#f8f8f8'), $x, $y, $W, $H)
  $g.FillRectangle((Brush $st.edge), $x, $y, $W, $S)
  $g.FillRectangle((Brush $st.edge), $x, $y+$H-$S, $W, $S)
  $g.FillRectangle((Brush $st.edge), $x, $y, $S, $H)
  $g.FillRectangle((Brush $st.edge), $x+$W-$S, $y, $S, $H)
  $g.FillRectangle((Brush $st.inner), $x+2*$S, $y+2*$S, $W-4*$S, $H-4*$S)
  $ink = Brush $st.ink
  $rk = if($i -eq 0){'A'} elseif($i -eq 1){'K'} else {'10'}
  DrawGlyph $g $FONT[[string]$rk[0]] ($x+3*$S) ($y+4*$S) $S $ink
  if($rk.Length -eq 2){ DrawGlyph $g $FONT[[string]$rk[1]] ($x+8*$S) ($y+4*$S) $S $ink }
  $ib = $icon[$su]
  for($r=0;$r -lt 7;$r++){ for($c=0;$c -lt 7;$c++){
    if($ib[$r] -band (64 -shr $c)){ $g.FillRectangle($ink, $x+($c+15)*$S, $y+($r+25)*$S, $S, $S) } } }
  $g.DrawString($su, (New-Object System.Drawing.Font('Consolas',14)), $ink, ($x+2), ($y+$H+4))
}
$g.Dispose()
$out = Join-Path $PSScriptRoot 'cards_preview.png'
$bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose()
$out