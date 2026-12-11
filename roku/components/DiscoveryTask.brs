sub init()
    m.top.functionName = "discoverServer"
end sub

function discoveryLocalAddress(ip as string) as boolean
    parts = ip.Split(".")
    if parts.Count() <> 4 then return false
    digits = CreateObject("roRegex", "^[0-9]{1,3}$", "")
    for each part in parts
        if not digits.IsMatch(part) then return false
        if part.ToInt() > 255 then return false
    end for
    a = parts[0].ToInt()
    b = parts[1].ToInt()
    return a = 10 or (a = 192 and b = 168) or (a = 172 and b >= 16 and b <= 31)
end function

function validDiscoveryPacket(packet as dynamic, nonce as string, preferred as string, ip as string) as boolean
    if type(packet) <> "roAssociativeArray" then return false
    if packet.service <> "home-cable" or packet.protocol <> 1 or packet.nonce <> nonce then return false
    if type(packet.serverId) <> "roString" and type(packet.serverId) <> "String" then return false
    if Len(packet.serverId) <> 36 then return false
    if preferred <> "" and preferred <> packet.serverId then return false
    if type(packet.port) <> "roInt" and type(packet.port) <> "Integer" then return false
    if packet.port < 1 or packet.port > 65535 then return false
    return discoveryLocalAddress(ip)
end function

function verifyDiscoveredServer(base as string, id as string) as boolean
    request = CreateObject("roUrlTransfer")
    port = CreateObject("roMessagePort")
    request.SetMessagePort(port)
    request.SetUrl(base + "/api/server-info")
    if not request.AsyncGetToString() then return false
    event = wait(1800, port)
    if type(event) = "roUrlEvent"
        if event.GetResponseCode() <> 200 then return false
        info = ParseJson(event.GetString())
        if type(info) <> "roAssociativeArray" then return false
        return info.service = "home-cable" and info.serverId = id
    end if
    request.AsyncCancel()
    return false
end function

sub discoverServer()
    port = CreateObject("roMessagePort")
    udp = CreateObject("roDataGramSocket")
    udp.SetMessagePort(port)
    udp.SetBroadcast(true)
    bind = CreateObject("roSocketAddress")
    bind.SetAddress("0.0.0.0:0")
    if not udp.SetAddress(bind)
        m.top.result = {error: "Could not start network discovery. Use manual server settings."}
        return
    end if
    destination = CreateObject("roSocketAddress")
    destination.SetAddress("255.255.255.255:8788")
    udp.SetSendToAddress(destination)
    udp.NotifyReadable(true)
    nonce = CreateObject("roDateTime").AsSeconds().ToStr() + "-" + Rnd(1000000).ToStr()
    payload = FormatJson({service: "home-cable-discover", protocol: 1, nonce: nonce})
    udp.SendStr(payload)
    clock = CreateObject("roTimespan")
    found = []
    resent = false
    while clock.TotalMilliseconds() < 4500
        event = wait(200, port)
        if not resent and clock.TotalMilliseconds() > 1500
            udp.SendStr(payload)
            resent = true
        end if
        if type(event) = "roSocketEvent" and udp.IsReadable()
            packet = ParseJson(udp.ReceiveStr(1024))
            ip = udp.GetReceivedFromAddress().GetHostName()
            if validDiscoveryPacket(packet, nonce, m.top.preferredId, ip)
                duplicate = false
                for each server in found
                    if server.serverId = packet.serverId then duplicate = true
                end for
                if not duplicate
                    base = "http://" + ip + ":" + packet.port.ToStr()
                    if verifyDiscoveredServer(base, packet.serverId)
                        found.Push({url: base, serverId: packet.serverId, name: packet.name})
                        if m.top.preferredId <> "" then exit while
                    end if
                end if
            end if
        end if
    end while
    udp.Close()
    if found.Count() = 1
        m.top.result = {server: found[0]}
    else if found.Count() > 1
        m.top.result = {servers: found}
    else
        m.top.result = {error: "Server not found. Keep your Windows PC on and connect both devices to the same home network. Press * for connection settings."}
    end if
end sub
