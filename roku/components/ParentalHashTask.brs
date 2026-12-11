sub init()
    m.top.functionName = "hashCode"
end sub

sub hashCode()
    request = m.top.request
    bytes = CreateObject("roByteArray")
    bytes.FromAsciiString("HomeCable/parental/" + m.top.code)
    digest = CreateObject("roEVPDigest")
    digest.Setup("sha256")
    hash = digest.Process(bytes)
    m.top.code = ""
    m.top.result = {request:request,hash:hash}
end sub
