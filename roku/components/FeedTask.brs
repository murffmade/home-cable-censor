sub init()
    m.top.functionName = "fetchGuide"
end sub

sub fetchGuide()
    request = CreateObject("roUrlTransfer")
    port = CreateObject("roMessagePort")
    request.SetMessagePort(port)
    request.SetUrl(m.top.url)
    request.SetCertificatesFile("common:/certs/ca-bundle.crt")
    request.InitClientCertificates()
    request.RetainBodyOnError(true)
    request.AddHeader("Accept", "application/json")
    if m.top.token <> "" then request.AddHeader("Authorization", "Bearer " + m.top.token)
    requestKey = ""
    timeout = 8000
    if m.top.payload <> ""
        payload = ParseJson(m.top.payload)
        if payload <> invalid and payload.requestKey <> invalid then requestKey = payload.requestKey
        if m.top.formEncoded then request.AddHeader("Content-Type", "application/x-www-form-urlencoded") else request.AddHeader("Content-Type", "application/json")
        started = request.AsyncPostFromString(m.top.payload)
        timeout = 35000
    else
        started = request.AsyncGetToString()
    end if
    if started
        event = wait(timeout, port)
        if type(event) = "roUrlEvent"
            m.top.result = parseFeedResponse(event.GetString(), event.GetResponseCode(), event.GetFailureReason(), requestKey)
            return
        else
            request.AsyncCancel()
        end if
    end if
    m.top.result = { error: "No signal. Check the server address, Windows firewall, and that both devices share a network.", requestKey: requestKey }
end sub

function parseFeedResponse(body as string, status as integer, failure as string, requestKey as string) as object
    data = invalid
    ' Epoch timestamps need double precision. Single precision rounds them to
    ' roughly two-minute steps, making each guide refresh restart logo fades.
    if Len(body.Trim()) > 0 then data = ParseJson(body, "d")
    if type(data) = "roAssociativeArray"
        data["httpStatus"] = status
        if requestKey <> "" then data["requestKey"] = requestKey
        return data
    end if
    message = "The server returned HTTP " + status.ToStr() + "."
    if status >= 200 and status < 300 then message = "The server returned an empty or unreadable response."
    if status < 0 then message = "Connection failed: " + failure
    print "HOME CABLE REQUEST ERROR: "; message
    result = {error: message}
    result["requestKey"] = requestKey
    return result
end function
