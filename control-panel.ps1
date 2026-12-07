Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase, System.Windows.Forms

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$LogsDir = Join-Path $Root 'logs'
New-Item -ItemType Directory -Force -Path $LogsDir | Out-Null

$ModelPath = Join-Path $Root 'models\Huihui-Qwen3.6-35B-A3B-Claude-4.7-Opus-abliterated.i1-IQ4_XS.gguf'
$LocalServer = Join-Path $Root 'runtime\llama-server.exe'
$FallbackServer = 'C:\Users\Riko\AppData\Roaming\Atomic Chat\data\llamacpp-upstream\backends\b13043\win-cuda-13.5-x64\build\bin\llama-server.exe'
$LlamaLog = Join-Path $LogsDir 'llama-server.log'
$LlamaErr = Join-Path $LogsDir 'llama-server.err.log'
$TunnelLog = Join-Path $LogsDir 'cloudflared.log'
$ConfigFile = Join-Path $Root 'control-panel.json'

$script:LlamaProc = $null
$script:TunnelProc = $null
$script:RenderUrl = ''

if (Test-Path $ConfigFile) {
  try {
    $cfg = Get-Content $ConfigFile -Raw | ConvertFrom-Json
    if ($cfg.renderUrl) { $script:RenderUrl = [string]$cfg.renderUrl }
  } catch {}
}

[xml]$xaml = @"
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="Local AI Control Panel"
        Width="600" Height="560"
        MinWidth="520" MinHeight="480"
        WindowStartupLocation="CenterScreen"
        Background="#131314" Foreground="#E3E3E3"
        FontFamily="Segoe UI">
  <Grid Margin="18">
    <Grid.RowDefinitions>
      <RowDefinition Height="Auto"/>
      <RowDefinition Height="Auto"/>
      <RowDefinition Height="Auto"/>
      <RowDefinition Height="Auto"/>
      <RowDefinition Height="*"/>
    </Grid.RowDefinitions>

    <StackPanel Grid.Row="0" Margin="0,0,0,14">
      <TextBlock Text="Local AI Control Panel" FontSize="22" FontWeight="SemiBold" Foreground="#A8C7FA"/>
      <TextBlock Text="Huihui-Qwen3.6-35B-A3B-Claude-4.7-Opus (IQ4_XS)" FontSize="12.5" Foreground="#9AA0A6" Margin="0,2,0,0"/>
    </StackPanel>

    <UniformGrid Grid.Row="1" Columns="3" Margin="0,0,0,14">
      <Border Background="#1E1F20" CornerRadius="12" Padding="12" Margin="0,0,8,0" BorderBrush="#2E3033" BorderThickness="1">
        <StackPanel>
          <TextBlock Text="AI ENGINE (:1337)" FontSize="11" Foreground="#9AA0A6"/>
          <TextBlock x:Name="TxtEngineStatus" Text="Stopped" FontSize="16" FontWeight="SemiBold" Foreground="#F28B82" Margin="0,4,0,0"/>
        </StackPanel>
      </Border>
      <Border Background="#1E1F20" CornerRadius="12" Padding="12" Margin="4,0,4,0" BorderBrush="#2E3033" BorderThickness="1">
        <StackPanel>
          <TextBlock Text="PEOPLE IN QUEUE" FontSize="11" Foreground="#9AA0A6"/>
          <TextBlock x:Name="TxtQueueCount" Text="0 waiting" FontSize="16" FontWeight="SemiBold" Foreground="#A8C7FA" Margin="0,4,0,0"/>
        </StackPanel>
      </Border>
      <Border Background="#1E1F20" CornerRadius="12" Padding="12" Margin="8,0,0,0" BorderBrush="#2E3033" BorderThickness="1">
        <StackPanel>
          <TextBlock Text="ACTIVE REQUEST" FontSize="11" Foreground="#9AA0A6"/>
          <TextBlock x:Name="TxtActiveStatus" Text="Idle" FontSize="16" FontWeight="SemiBold" Foreground="#E3E3E3" Margin="0,4,0,0"/>
        </StackPanel>
      </Border>
    </UniformGrid>

    <Border Grid.Row="2" Background="#1E1F20" CornerRadius="12" Padding="12" Margin="0,0,0,12" BorderBrush="#2E3033" BorderThickness="1">
      <StackPanel>
        <TextBlock Text="Cloudflare Tunnel URL (paste + /v1 into Render ATOMIC_BASE_URL)" FontSize="11.5" Foreground="#9AA0A6" Margin="0,0,0,6"/>
        <Grid>
          <Grid.ColumnDefinitions>
            <ColumnDefinition Width="*"/>
            <ColumnDefinition Width="Auto"/>
          </Grid.ColumnDefinitions>
          <TextBox x:Name="TxtTunnelUrl" IsReadOnly="True" Text="Not started" Background="#131314" Foreground="#E3E3E3" BorderBrush="#333537" Padding="8,6" FontFamily="Consolas" FontSize="12"/>
          <Button x:Name="BtnCopyTunnel" Grid.Column="1" Content="Copy /v1" Margin="8,0,0,0" Padding="12,6" Background="#282A2C" Foreground="#E3E3E3" BorderThickness="0" Cursor="Hand"/>
        </Grid>

        <TextBlock Text="Render Website URL (optional — for live Render queue monitoring)" FontSize="11.5" Foreground="#9AA0A6" Margin="0,10,0,6"/>
        <Grid>
          <Grid.ColumnDefinitions>
            <ColumnDefinition Width="*"/>
            <ColumnDefinition Width="Auto"/>
          </Grid.ColumnDefinitions>
          <TextBox x:Name="TxtRenderUrl" Background="#131314" Foreground="#E3E3E3" BorderBrush="#333537" Padding="8,6" FontSize="12"/>
          <Button x:Name="BtnOpenWeb" Grid.Column="1" Content="Open Site" Margin="8,0,0,0" Padding="12,6" Background="#282A2C" Foreground="#E3E3E3" BorderThickness="0" Cursor="Hand"/>
        </Grid>
      </StackPanel>
    </Border>

    <StackPanel Grid.Row="3" Orientation="Horizontal" Margin="0,0,0,12">
      <Button x:Name="BtnStart" Content="Start AI + Tunnel" Padding="16,9" Background="#A8C7FA" Foreground="#062E6F" FontWeight="SemiBold" BorderThickness="0" Cursor="Hand" Margin="0,0,10,0"/>
      <Button x:Name="BtnStop" Content="Stop AI + Tunnel" Padding="16,9" Background="#3C2526" Foreground="#F28B82" FontWeight="SemiBold" BorderThickness="0" Cursor="Hand"/>
    </StackPanel>

    <Border Grid.Row="4" Background="#0D0E10" CornerRadius="10" Padding="10" BorderBrush="#2E3033" BorderThickness="1">
      <TextBox x:Name="TxtLogs" IsReadOnly="True" TextWrapping="Wrap" VerticalScrollBarVisibility="Auto" Background="Transparent" Foreground="#C4C7C5" BorderThickness="0" FontFamily="Consolas" FontSize="11.5"/>
    </Border>
  </Grid>
</Window>
"@

$reader = New-Object System.Xml.XmlNodeReader $xaml
$window = [Windows.Markup.XamlReader]::Load($reader)

$TxtEngineStatus = $window.FindName('TxtEngineStatus')
$TxtQueueCount   = $window.FindName('TxtQueueCount')
$TxtActiveStatus = $window.FindName('TxtActiveStatus')
$TxtTunnelUrl    = $window.FindName('TxtTunnelUrl')
$TxtRenderUrl    = $window.FindName('TxtRenderUrl')
$TxtLogs         = $window.FindName('TxtLogs')
$BtnStart        = $window.FindName('BtnStart')
$BtnStop         = $window.FindName('BtnStop')
$BtnCopyTunnel   = $window.FindName('BtnCopyTunnel')
$BtnOpenWeb      = $window.FindName('BtnOpenWeb')

$TxtRenderUrl.Text = $script:RenderUrl

function Save-Config {
  $val = $TxtRenderUrl.Text.Trim().TrimEnd('/')
  @{ renderUrl = $val } | ConvertTo-Json | Set-Content -Path $ConfigFile -Encoding UTF8
}

$TxtRenderUrl.Add_LostFocus({ Save-Config })

function Stop-LocalAi {
  if ($script:TunnelProc -and -not $script:TunnelProc.HasExited) {
    Stop-Process -Id $script:TunnelProc.Id -Force -ErrorAction SilentlyContinue
  }
  if ($script:LlamaProc -and -not $script:LlamaProc.HasExited) {
    Stop-Process -Id $script:LlamaProc.Id -Force -ErrorAction SilentlyContinue
  }
  Get-Process -Name 'llama-server', 'cloudflared' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  $script:TunnelProc = $null
  $script:LlamaProc = $null
  $TxtTunnelUrl.Text = 'Not started'
}

function Start-LocalAi {
  $portInUse = Get-NetTCPConnection -LocalPort 1337 -State Listen -ErrorAction SilentlyContinue
  if ($portInUse) {
    [System.Windows.MessageBox]::Show("Port 1337 is already in use (close Atomic Chat first).", "Port Busy", "OK", "Warning") | Out-Null
    return
  }

  $serverExe = if (Test-Path $LocalServer) { $LocalServer } elseif (Test-Path $FallbackServer) { $FallbackServer } else { $null }
  if (-not $serverExe) {
    [System.Windows.MessageBox]::Show("llama-server.exe not found.", "Missing Binary", "OK", "Error") | Out-Null
    return
  }
  if (-not (Test-Path $ModelPath)) {
    [System.Windows.MessageBox]::Show("Model file not found at $ModelPath", "Missing Model", "OK", "Error") | Out-Null
    return
  }

  "" | Set-Content $TunnelLog
  "" | Set-Content $LlamaErr

  $llamaArgs = @(
    '-m', "`"$ModelPath`"",
    '-a', 'huihui-qwen3.6-35b-a3b-claude-4.7-opus',
    '--host', '127.0.0.1',
    '--port', '1337',
    '--ctx-size', '16384',
    '--parallel', '1',
    '--fit', 'on',
    '--flash-attn', 'auto',
    '--sleep-idle-seconds', '300',
    '--poll', '0',
    '--prio', '-1',
    '--no-webui',
    '--jinja'
  )

  $script:LlamaProc = Start-Process -FilePath $serverExe -ArgumentList $llamaArgs -WindowStyle Hidden -PassThru -RedirectStandardOutput $LlamaLog -RedirectStandardError $LlamaErr
  $script:TunnelProc = Start-Process -FilePath 'cloudflared' -ArgumentList @('tunnel', '--url', 'http://127.0.0.1:1337') -WindowStyle Hidden -PassThru -RedirectStandardError $TunnelLog
}

$BtnStart.Add_Click({ Start-LocalAi })
$BtnStop.Add_Click({ Stop-LocalAi })

$BtnCopyTunnel.Add_Click({
  $u = $TxtTunnelUrl.Text.Trim()
  if ($u -match '^https://') {
    [System.Windows.Forms.Clipboard]::SetText("$u/v1")
  }
})

$BtnOpenWeb.Add_Click({
  Save-Config
  $target = $TxtRenderUrl.Text.Trim().TrimEnd('/')
  if (-not $target) { $target = 'http://localhost:3001' }
  Start-Process $target
})

$timer = New-Object System.Windows.Threading.DispatcherTimer
$timer.Interval = [TimeSpan]::FromSeconds(5)
$timer.Add_Tick({
  # 1. Check local llama-server status
  $engineOnline = $false
  $localBusy = $false
  try {
    $m = Invoke-RestMethod 'http://127.0.0.1:1337/v1/models' -TimeoutSec 1 -ErrorAction Stop
    if ($m.data.Count -gt 0) {
      $engineOnline = $true
      $TxtEngineStatus.Text = 'Online'
      $TxtEngineStatus.Foreground = '#81C995'
    } else {
      $TxtEngineStatus.Text = 'Port 1337 (No Model)'
      $TxtEngineStatus.Foreground = '#FDD663'
    }
  } catch {
    $runningProc = Get-Process -Name 'llama-server' -ErrorAction SilentlyContinue
    if ($runningProc) {
      $TxtEngineStatus.Text = 'Loading...'
      $TxtEngineStatus.Foreground = '#FDD663'
    } else {
      $TxtEngineStatus.Text = 'Stopped'
      $TxtEngineStatus.Foreground = '#F28B82'
    }
  }

  if ($engineOnline) {
    try {
      $slots = Invoke-RestMethod 'http://127.0.0.1:1337/slots' -TimeoutSec 1 -ErrorAction Stop
      if ($slots -and $slots[0].is_processing) { $localBusy = $true }
    } catch {}
  }

  # 2. Check Cloudflare Tunnel URL from log
  if (Test-Path $TunnelLog) {
    $tContent = Get-Content $TunnelLog -Raw -ErrorAction SilentlyContinue
    if ($tContent -match '(https://[a-z0-9-]+\.trycloudflare\.com)') {
      $TxtTunnelUrl.Text = $Matches[1]
    }
  }

  # 3. Check Queue count (Render URL if provided, else local slot state)
  $renderBase = $TxtRenderUrl.Text.Trim().TrimEnd('/')
  $gotRemoteQueue = $false
  if ($renderBase -match '^https?://') {
    try {
      $health = Invoke-RestMethod "$renderBase/api/health" -TimeoutSec 2 -ErrorAction Stop
      if ($null -ne $health.queue) {
        $gotRemoteQueue = $true
        $waiting = [int]$health.queue.waiting
        $active = [int]$health.queue.active
        $TxtQueueCount.Text = "$waiting waiting"
        $TxtActiveStatus.Text = if ($active -gt 0) { "Busy ($active)" } else { 'Idle' }
      }
    } catch {}
  }
  if (-not $gotRemoteQueue) {
    $TxtQueueCount.Text = '0 waiting'
    $TxtActiveStatus.Text = if ($localBusy) { 'Generating' } else { 'Idle' }
  }

  # 4. Update tail logs
  $logText = ''
  if (Test-Path $LlamaErr) {
    $tail = Get-Content $LlamaErr -Tail 12 -ErrorAction SilentlyContinue
    if ($tail) { $logText += "[llama-server]`n" + ($tail -join "`n") + "`n`n" }
  }
  if (Test-Path $TunnelLog) {
    $tTail = Get-Content $TunnelLog -Tail 8 -ErrorAction SilentlyContinue
    if ($tTail) { $logText += "[cloudflared]`n" + ($tTail -join "`n") }
  }
  if ($logText) {
    $TxtLogs.Text = $logText
    $TxtLogs.ScrollToEnd()
  }
})

$timer.Start()
$window.ShowDialog() | Out-Null
$timer.Stop()
