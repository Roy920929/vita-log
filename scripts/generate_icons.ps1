Add-Type -AssemblyName System.Drawing

$ErrorActionPreference = 'Stop'

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$iconsDir = Join-Path (Split-Path -Parent $scriptDir) 'icons'
New-Item -ItemType Directory -Force -Path $iconsDir | Out-Null

function New-VitaIcon {
    param(
        [int]$Size,
        [string]$OutputPath
    )

    $bmp = New-Object System.Drawing.Bitmap($Size, $Size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality

    $s = [float]$Size / 108.0

    # Deep charcoal-emerald background (#0B1713)
    $bgColor = [System.Drawing.Color]::FromArgb(255, 11, 23, 19)
    $g.Clear($bgColor)

    # Outer subtle emerald glow circle (#112A22) - radius 44 centered at (54, 54)
    $outerBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 17, 42, 34))
    $g.FillEllipse($outerBrush, 10 * $s, 10 * $s, 88 * $s, 88 * $s)

    # Inner deep emerald circle (#0D201A) - radius 36 centered at (54, 54)
    $innerBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 13, 32, 26))
    $g.FillEllipse($innerBrush, 18 * $s, 18 * $s, 72 * $s, 72 * $s)

    # Subtle radial ring stroke for polish
    $ringPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(65, 16, 185, 129), [float](1.1 * $s))
    $g.DrawEllipse($ringPen, 10 * $s, 10 * $s, 88 * $s, 88 * $s)

    # Minimalist crisp white V stroke (#ECFDF5): M31,34 L51,76 L72,34
    $vPath = New-Object System.Drawing.Drawing2D.GraphicsPath
    $vPoints = [System.Drawing.PointF[]]@(
        (New-Object System.Drawing.PointF((31 * $s), (34 * $s))),
        (New-Object System.Drawing.PointF((51 * $s), (76 * $s))),
        (New-Object System.Drawing.PointF((72 * $s), (34 * $s)))
    )
    $vPath.AddLines($vPoints)
    $vPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 236, 253, 245), [float](6.2 * $s))
    $vPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $vPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
    $vPen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
    $g.DrawPath($vPen, $vPath)

    # Emerald vitality leaf rising from right arm of V (#10B981)
    # Path: M62,48 C62,36 72,27 81,27 C81,37 74,47 62,48 Z
    $leafPath = New-Object System.Drawing.Drawing2D.GraphicsPath
    $leafPath.AddBezier(
        [float](62 * $s), [float](48 * $s),
        [float](62 * $s), [float](36 * $s),
        [float](72 * $s), [float](27 * $s),
        [float](81 * $s), [float](27 * $s)
    )
    $leafPath.AddBezier(
        [float](81 * $s), [float](27 * $s),
        [float](81 * $s), [float](37 * $s),
        [float](74 * $s), [float](47 * $s),
        [float](62 * $s), [float](48 * $s)
    )
    $leafPath.CloseFigure()
    $leafBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 16, 185, 129))
    $g.FillPath($leafBrush, $leafPath)

    # Bright emerald leaf vein highlight (#A7F3D0): M64,46 L76,33
    $veinPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 167, 243, 208), [float](1.8 * $s))
    $veinPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $veinPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
    $g.DrawLine($veinPen, [float](64 * $s), [float](46 * $s), [float](76 * $s), [float](33 * $s))

    # Emerald heart-rate pulse line across lower V (#34D399)
    # M28,58 L39,58 L44,50 L50,64 L56,54 L61,58 L78,58
    $pulsePath = New-Object System.Drawing.Drawing2D.GraphicsPath
    $pulsePoints = [System.Drawing.PointF[]]@(
        (New-Object System.Drawing.PointF((28 * $s), (58 * $s))),
        (New-Object System.Drawing.PointF((39 * $s), (58 * $s))),
        (New-Object System.Drawing.PointF((44 * $s), (50 * $s))),
        (New-Object System.Drawing.PointF((50 * $s), (64 * $s))),
        (New-Object System.Drawing.PointF((56 * $s), (54 * $s))),
        (New-Object System.Drawing.PointF((61 * $s), (58 * $s))),
        (New-Object System.Drawing.PointF((78 * $s), (58 * $s)))
    )
    $pulsePath.AddLines($pulsePoints)
    $pulsePen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 52, 211, 153), [float](3.2 * $s))
    $pulsePen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $pulsePen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
    $pulsePen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
    $g.DrawPath($pulsePen, $pulsePath)

    $bmp.Save($OutputPath, [System.Drawing.Imaging.ImageFormat]::Png)

    $pulsePen.Dispose()
    $pulsePath.Dispose()
    $veinPen.Dispose()
    $leafBrush.Dispose()
    $leafPath.Dispose()
    $vPen.Dispose()
    $vPath.Dispose()
    $ringPen.Dispose()
    $innerBrush.Dispose()
    $outerBrush.Dispose()
    $g.Dispose()
    $bmp.Dispose()
}

$targets = @(
    @{ Size = 180; File = 'icon-180.png' },
    @{ Size = 192; File = 'icon-192.png' },
    @{ Size = 512; File = 'icon-512.png' }
)

foreach ($t in $targets) {
    $outFile = Join-Path $iconsDir $t.File
    New-VitaIcon -Size $t.Size -OutputPath $outFile
    $info = Get-Item $outFile
    Write-Output ("Generated {0} ({1}x{1}, {2} bytes)" -f $t.File, $t.Size, $info.Length)
}
